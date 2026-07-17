@echo off
echo Starting SeaFlix...
echo.
echo Backend: http://localhost:3001
echo Frontend: http://localhost:3000
echo.
start "SeaFlix Server" cmd /c "cd /d %~dp0 && node --import tsx server/src/index.ts"
timeout /t 3 /nobreak > nul
start "SeaFlix Client" cmd /c "cd /d %~dp0\client && npx vite --open"
echo.
echo SeaFlix is starting! The browser should open automatically.
echo Press any key to close this window (servers will keep running).
pause > nul
