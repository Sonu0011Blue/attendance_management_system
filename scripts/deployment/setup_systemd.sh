#!/usr/bin/env bash
# ==============================================================================
# Hostinger VPS Production Setup Script
# Configures Gunicorn web daemon, Outbox notification worker, and systemd timer.
#
# Environment variables:
#   AMS_ROOT    - Base directory for installation (default: /opt/ams)
#   AMS_USER    - Process execution user (default: www-data)
#   AMS_GROUP   - Process execution group (default: www-data)
# ==============================================================================

set -euo pipefail

AMS_ROOT="${AMS_ROOT:-/opt/ams}"
AMS_USER="${AMS_USER:-www-data}"
AMS_GROUP="${AMS_GROUP:-www-data}"
BACKEND_DIR="${AMS_ROOT}/attendance_management_system/backend"
VENV_DIR="${AMS_ROOT}/venv"
LOG_DIR="/var/log/ams"

echo "⚙️ Setting up AMS directories..."
sudo mkdir -p "${LOG_DIR}"
sudo chown -R "${AMS_USER}:${AMS_GROUP}" "${LOG_DIR}"

echo "⚙️ Creating Gunicorn systemd service..."
cat << EOF | sudo tee /etc/systemd/system/ams.service
[Unit]
Description=Gunicorn daemon for College Attendance Management System
After=network.target

[Service]
User=${AMS_USER}
Group=${AMS_GROUP}
WorkingDirectory=${BACKEND_DIR}
EnvironmentFile=-${BACKEND_DIR}/.env
ExecStart=${VENV_DIR}/bin/gunicorn \\
          --access-logfile ${LOG_DIR}/gunicorn_access.log \\
          --error-logfile ${LOG_DIR}/gunicorn_error.log \\
          --workers 3 \\
          --bind unix:/run/ams.sock \\
          config.wsgi:application
Restart=always
RestartSec=5s
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF

echo "⚙️ Creating Notification Outbox systemd service & timer..."
cat << EOF | sudo tee /etc/systemd/system/ams-outbox.service
[Unit]
Description=Attendance Management System - Notification Outbox Worker
After=network.target

[Service]
Type=oneshot
User=${AMS_USER}
Group=${AMS_GROUP}
WorkingDirectory=${BACKEND_DIR}
EnvironmentFile=-${BACKEND_DIR}/.env
ExecStart=${VENV_DIR}/bin/python manage.py process_notification_outbox --batch-size 50
StandardOutput=journal
StandardError=journal
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true
EOF

cat << 'EOF' | sudo tee /etc/systemd/system/ams-outbox.timer
[Unit]
Description=Run AMS Notification Outbox Worker every 5 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
Persistent=true

[Install]
WantedBy=timers.target
EOF

echo "🔄 Reloading systemd daemons..."
sudo systemctl daemon-reload
echo "✅ Services configured successfully."
echo "   Start web:    sudo systemctl enable --now ams"
echo "   Start worker: sudo systemctl enable --now ams-outbox.timer"
