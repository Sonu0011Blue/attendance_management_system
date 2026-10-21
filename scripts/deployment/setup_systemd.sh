#!/usr/bin/env bash
# ==============================================================================
# Hostinger VPS Production Setup Script
# Configures Gunicorn systemd service and Nginx reverse proxy configuration.
# ==============================================================================

set -euo pipefail

APP_DIR="/opt/ams"
USER="www-data"
GROUP="www-data"

echo "⚙️ Creating Gunicorn systemd service..."

cat << 'EOF' | sudo tee /etc/systemd/system/ams.service
[Unit]
Description=Gunicorn daemon for College Attendance Management System
After=network.target

[Service]
User=www-data
Group=www-data
WorkingDirectory=/opt/ams/attendance_management_system/backend
ExecStart=/opt/ams/venv/bin/gunicorn \
          --access-logfile /var/log/ams/gunicorn_access.log \
          --error-logfile /var/log/ams/gunicorn_error.log \
          --workers 3 \
          --bind unix:/run/ams.sock \
          config.wsgi:application
Restart=always

[Install]
WantedBy=multi-user.target
EOF

echo "🔄 Reloading systemd daemons..."
sudo systemctl daemon-reload
echo "✅ ams.service created. Start with: sudo systemctl start ams"
