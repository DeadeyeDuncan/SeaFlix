@echo off
echo ============================================
echo  SeaFlix Installer Builder
echo ============================================
echo.

cd /d %~dp0

echo [1/6] Building client...
cd client
call npx vite build
if errorlevel 1 (
    echo ERROR: Client build failed!
    pause
    exit /b 1
)
cd ..

echo.
echo [2/6] Building server...
cd server
call npx tsc
if errorlevel 1 (
    echo ERROR: Server build failed!
    pause
    exit /b 1
)
cd ..

echo.
echo [3/6] Assembling package...
if exist build-pkg rmdir /s /q build-pkg
mkdir build-pkg
mkdir build-pkg\client\dist
mkdir build-pkg\server\dist
mkdir build-pkg\server\data

:: Copy built client
xcopy /s /e /q client\dist build-pkg\client\dist\

:: Copy compiled server
xcopy /s /e /q server\dist build-pkg\server\dist\

:: Copy server data directory if it exists
if exist server\data xcopy /s /e /q server\data build-pkg\server\data\

:: Copy shared types (compiled)
if exist shared mkdir build-pkg\shared
if exist shared xcopy /s /e /q shared build-pkg\shared\

:: Copy assets
copy "Water.mp4" build-pkg\ > nul 2>&1
copy "Pirate Flag.webp" build-pkg\ > nul 2>&1
copy "electron\icon.ico" build-pkg\ > nul 2>&1

:: Bundle .env so the packaged app ships with working credentials + media root
:: (private use). settings.json in %APPDATA% still overrides this at runtime.
copy ".env" build-pkg\ > nul 2>&1

echo.
echo [4/6] Installing production server dependencies...
cd build-pkg\server

:: Create a package.json for production dependencies only
echo {"name":"sea-flix-server","version":"1.0.0","private":true,"type":"module","dependencies":{"compression":"^1.7.5","cors":"^2.8.5","dotenv":"^16.4.7","express":"^4.21.2","chokidar":"^4.0.3"}} > package.json
call npm install --omit=dev
cd ..\..

echo.
echo [5/6] Installing Electron dependencies...
cd electron
call npm install electron electron-builder --save-dev
cd ..

echo.
echo [6/6] Packaging with electron-builder...
cd electron
:: Build the targets configured in package.json (dir + portable).
:: Do NOT pass "--win nsis" — NSIS triggers the winCodeSign symlink
:: extraction failure on Windows without Developer Mode (see changelog
:: 2026-05-04), which is why the target was switched to dir+portable.
call npx electron-builder --win
cd ..

echo.
echo ============================================
echo  Build complete!
echo  Output: dist-electron/
echo ============================================
pause
