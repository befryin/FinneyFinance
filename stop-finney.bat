@echo off
setlocal
cd /d "%~dp0"

echo Stopping Finney...
docker compose down

echo.
echo Finney has been stopped. Your data remains safely saved in data\finney.db.
echo.
pause
