@echo off
rem ==============================================================================
rem Docker Desktop Readiness Launcher for Windows
rem Resolves relative path to ensure-docker.ps1 and preserves exit code.
rem Compatible with Command Prompt, PowerShell, and Explorer double-click.
rem ==============================================================================

setlocal
set "SCRIPT_DIR=%~dp0"
set "PS_SCRIPT=%SCRIPT_DIR%ensure-docker.ps1"

if not exist "%PS_SCRIPT%" (
    echo [Docker-Launcher] [ERROR] PowerShell script not found: "%PS_SCRIPT%"
    exit /b 1
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%" %*
set "EXIT_CODE=%ERRORLEVEL%"

if %EXIT_CODE% NEQ 0 (
    echo [Docker-Launcher] Execution failed with exit code %EXIT_CODE%.
)

rem Detect Explorer double-click: %cmdcmdline% contains the script name when launched by shell
echo %cmdcmdline% | findstr /i /c:"%~nx0" >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    if /i not "%~1"=="-NoPause" if /i not "%~1"=="--no-pause" (
        echo.
        echo [Docker-Launcher] Finished. Closing in 5 seconds or press any key...
        timeout /t 5 >nul 2>&1
    )
)

exit /b %EXIT_CODE%
