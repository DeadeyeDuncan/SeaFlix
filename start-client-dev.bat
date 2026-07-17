@echo off
set PATH=C:\Program Files\nodejs;%PATH%
cd /d "%~dp0client"
npx vite --port 3000
