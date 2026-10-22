# Windows Docker Desktop Automation & Staging Utilities

This directory provides utilities to verify, automate, and diagnose Docker Desktop readiness on Windows for local PostgreSQL staging and deployment testing.

---

## 1. File Summary

| File | Purpose | Invocation Method |
| :--- | :--- | :--- |
| `ensure-docker.ps1` | Core PowerShell script that checks Docker CLI, tests engine responsiveness, attempts non-elevated startup if stopped, and polls until responsive. | PowerShell terminal |
| `ensure-docker.cmd` | Convenient Windows launcher that wraps `ensure-docker.ps1`, preserves exit codes, and supports Explorer double-click. | Explorer double-click or Command Prompt |
| `start-staging.ps1` | Pre-flight validator for the staging Docker Compose environment. Validates Compose syntax without starting services automatically. | PowerShell terminal |
| `test-ensure-docker-scenarios.ps1` | Automated regression test harness verifying 8 real scenarios and failure modes. | PowerShell terminal |

---

## 2. Usage Instructions

### 2.1 How to Run from PowerShell

Open a PowerShell terminal (no Administrator elevation required) and run:

```powershell
# Standard check with default 180s timeout
powershell -ExecutionPolicy Bypass -File .\scripts\windows\ensure-docker.ps1

# Custom timeout (e.g., 60 seconds)
powershell -ExecutionPolicy Bypass -File .\scripts\windows\ensure-docker.ps1 -TimeoutSeconds 60

# Check-only mode (does not attempt startup if stopped)
powershell -ExecutionPolicy Bypass -File .\scripts\windows\ensure-docker.ps1 -SkipStart
```

### 2.2 How to Launch by Double-Clicking

Double-click `ensure-docker.cmd` directly in Windows File Explorer:
1. It automatically resolves relative paths and launches PowerShell with execution policy bypass.
2. If Docker is running, it reports success and closes after a 5-second countdown.
3. If Docker is stopped, it starts Docker Desktop and waits for the engine to initialize.
4. If an error occurs, the window remains open with actionable diagnostics.

### 2.3 How to Start Staging After Docker Becomes Ready

Run the staging helper to validate configuration syntax without side effects:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\windows\start-staging.ps1
```

Once pre-flight validation succeeds, launch the staging stack manually with:

```powershell
docker compose -f docker-compose.staging.yml up -d --build
```

To view logs:
```powershell
docker compose -f docker-compose.staging.yml logs -f
```

To verify health:
```powershell
curl -i http://localhost/api/v1/health/
```

To stop staging cleanly without deleting database volumes:
```powershell
docker compose -f docker-compose.staging.yml stop
```

---

## 3. Distinguishing a Running Docker Desktop App from a Responsive Docker Engine

A common pitfall on Windows is assuming that because the `Docker Desktop.exe` process is present in Task Manager or the tray icon is visible, Docker is ready to execute containers.

* **Docker Desktop GUI Application:** The Electron/WinUI frontend that manages user settings, tray icon, and background engine initialization.
* **Docker Engine (Daemon):** The actual container engine running inside a WSL 2 Linux VM (`docker-desktop`) or Hyper-V VM.

| State | Process in Task Manager | `docker version --format '{{.Server.Version}}'` | `docker info` | Ready for Compose? |
| :--- | :---: | :---: | :---: | :---: |
| **Fully Operational** | Running | Returns version (e.g. `29.6.1`) | Exits `0` | **YES** |
| **Initializing / Starting** | Running | Connection refused / npipe timeout | Exits non-zero | **NO** |
| **WSL 2 Backend Paused** | Running | Daemon unresponsive | Exits non-zero | **NO** |
| **Stopped** | Not running | Connection refused | Exits non-zero | **NO** |

> [!IMPORTANT]
> `ensure-docker.ps1` **never** assumes Docker is ready simply because `Docker Desktop.exe` is running. It polls and gates success strictly on `docker info` returning exit code `0`.

---

## 4. Diagnosing Docker Desktop Startup Failures

If `ensure-docker.ps1` reports an error or times out:

1. **WSL 2 Backend Health:**
   Check the status of WSL distributions in PowerShell:
   ```powershell
   wsl --status
   wsl -l -v
   ```
   Both `docker-desktop` and `docker-desktop-data` should show state `Running`.

2. **Docker Desktop GUI Prompts:**
   Open the Docker Desktop window from the Windows Start menu. Look for:
   - Subscription or Terms of Service acceptance dialogs blocking startup.
   - Prompts to install/update the WSL kernel package.
   - Settings > General > "Use the WSL 2 based engine" toggled on.

3. **Built-in Diagnostic Tool:**
   Run the official Docker diagnostic command:
   ```powershell
   docker desktop diagnose
   ```

4. **Engine Mode:**
   Ensure Docker Desktop is set to Linux containers (not Windows containers):
   ```powershell
   docker desktop engine list
   ```

---

## 5. Limitations of Automated Startup

* **Initial Terms of Service / First-Run Wizard:** If Docker Desktop was freshly installed and the user has never accepted the Terms of Service, Docker GUI requires manual one-time user interaction.
* **WSL 2 Kernel Missing:** If the Windows machine lacks the WSL 2 Linux kernel update package, Docker Desktop will display an error modal that cannot be bypassed via CLI.
* **Hyper-V / Virtualization Disabled in BIOS:** If VT-x/AMD-V virtualization is disabled in the machine's BIOS/UEFI, Docker engine will fail to start.
* **Administrative Windows Service Restarts:** The scripts deliberately do not attempt to force-restart Windows services (`com.docker.service`) as that requires elevated Administrator privileges and can interfere with active user sessions.
