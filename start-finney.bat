@echo off
setlocal
cd /d "%~dp0"

echo ============================================
echo   Finney Personal Finance - Launcher
echo ============================================
echo.

REM 1. Check that Docker Desktop is installed and running
docker info >nul 2>&1
if errorlevel 1 (
    echo [!] Docker Desktop does not appear to be running.
    echo.
    echo Please open Docker Desktop from the Start Menu, wait until
    echo the bottom-left status says "Engine running" ^(green^),
    echo and then double-click start-finney.bat again.
    echo.
    pause
    exit /b 1
)

REM 2. Create artifacts\finney-api\.env with a random JWT_SECRET if it does not exist
if not exist "artifacts\finney-api\.env" (
    echo Creating local security configuration ^(artifacts\finney-api\.env^)...
    powershell -NoProfile -Command "$b = New-Object byte[] 32; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); $s = -join ($b | ForEach-Object { $_.ToString('x2') }); \"PORT=3030`nJWT_SECRET=$s\" | Out-File -Encoding ascii -FilePath 'artifacts\finney-api\.env'"
    if errorlevel 1 (
        echo [!] Could not create artifacts\finney-api\.env automatically.
        echo Please create it manually using Notepad ^(see README.md^).
        pause
        exit /b 1
    )
    echo Local configuration created!
    echo.
)

REM 3. Build and start Finney containers
echo Starting Finney... ^(The first run takes 2-5 minutes while Docker downloads and builds.^)
echo.
docker compose up --build -d
if errorlevel 1 (
    echo.
    echo [!] Failed to start Finney. Check the message above for details.
    pause
    exit /b 1
)

echo.
echo ============================================
echo   Finney is now running!
echo   Opening http://localhost:7575 in your browser...
echo ============================================
echo.
timeout /t 3 /nobreak >nul
start "" "http://localhost:7575"
pause
