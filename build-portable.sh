#!/bin/bash
# SeaFlix Portable App Builder
# Builds a standalone Electron app that runs from any drive
set -e

cd "$(dirname "$0")"
ROOT="$(pwd)"

echo "============================================"
echo " SeaFlix Portable App Builder"
echo "============================================"
echo ""

echo "[1/6] Building client..."
cd client && npx vite build && cd "$ROOT"

echo ""
echo "[2/6] Building server..."
cd server && npx tsc && cd "$ROOT"

echo ""
echo "[3/6] Assembling package..."
rm -rf build-pkg
mkdir -p build-pkg/client/dist build-pkg/server/dist build-pkg/server/data build-pkg/shared

cp -r client/dist/* build-pkg/client/dist/
cp -r server/dist/* build-pkg/server/dist/
[ -d server/data ] && cp -r server/data/* build-pkg/server/data/ 2>/dev/null || true
cp -r shared/* build-pkg/shared/
cp "Water.mp4" build-pkg/ 2>/dev/null || true
cp "Pirate Flag.webp" build-pkg/ 2>/dev/null || true
cp .env build-pkg/.env 2>/dev/null || true

echo ""
echo "[4/6] Installing production server dependencies..."
cd build-pkg/server
cat > package.json << 'PKGJSON'
{"name":"sea-flix-server","version":"1.0.0","type":"module","dependencies":{"cors":"^2.8.5","dotenv":"^16.4.7","express":"^4.21.2","chokidar":"^4.0.3"}}
PKGJSON
npm install --omit=dev
cd "$ROOT"

echo ""
echo "[5/6] Installing Electron (if needed)..."
cd electron
npm ls electron 2>/dev/null || npm install electron --save-dev
cd "$ROOT"

echo ""
echo "[6/6] Assembling Electron app..."
rm -rf dist-electron/SeaFlix
mkdir -p dist-electron/SeaFlix

# Copy Electron runtime
cp -r electron/node_modules/electron/dist/* dist-electron/SeaFlix/

# Rename to SeaFlix
mv dist-electron/SeaFlix/electron.exe dist-electron/SeaFlix/SeaFlix.exe

# Create app structure
mkdir -p dist-electron/SeaFlix/resources/app
mkdir -p dist-electron/SeaFlix/resources/sea-flix

# Copy Electron main process
cp electron/main.js dist-electron/SeaFlix/resources/app/
echo '{"name":"seaflix","version":"1.0.0","main":"main.js"}' > dist-electron/SeaFlix/resources/app/package.json

# Copy app resources (use cp with dotglob-like behavior for .env)
cp -r build-pkg/* dist-electron/SeaFlix/resources/sea-flix/
cp build-pkg/.env dist-electron/SeaFlix/resources/sea-flix/.env 2>/dev/null || true

echo ""
echo "============================================"
echo " Build complete!"
echo " Output: dist-electron/SeaFlix/"
echo " Size: $(du -sh dist-electron/SeaFlix/ | cut -f1)"
echo " Run: dist-electron/SeaFlix/SeaFlix.exe"
echo "============================================"
