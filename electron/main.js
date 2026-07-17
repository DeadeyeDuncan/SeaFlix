const { app, BrowserWindow, dialog, shell, screen } = require('electron');
const { fork, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const net = require('net');

// GPU acceleration flags — AMD GPUs are often on Chromium's blocklist,
// these force hardware rendering for video decode + compositing
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-features', 'CanvasOopRasterization,Vulkan');

let mainWindow = null;
let serverProcess = null;
let serverPort = 3001;
let appIsQuitting = false;
let serverReady = false;

// Single instance lock — prevent spawning duplicate servers
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.exit(0);
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

let windowStatePath = null;

function loadWindowState() {
  if (!windowStatePath) return { width: 1400, height: 900 };
  try {
    const raw = fs.readFileSync(windowStatePath, 'utf8');
    const s = JSON.parse(raw);
    if (typeof s.width !== 'number' || typeof s.height !== 'number') {
      return { width: 1400, height: 900 };
    }
    // Validate saved position is on a visible display
    if (typeof s.x === 'number' && typeof s.y === 'number') {
      const displays = screen.getAllDisplays();
      const visible = displays.some(d => {
        const b = d.bounds;
        return s.x >= b.x - 100 && s.x < b.x + b.width &&
               s.y >= b.y - 100 && s.y < b.y + b.height;
      });
      if (!visible) {
        delete s.x;
        delete s.y;
      }
    }
    // Clamp size to primary display work area
    const primary = screen.getPrimaryDisplay();
    if (s.width > primary.workAreaSize.width) s.width = primary.workAreaSize.width;
    if (s.height > primary.workAreaSize.height) s.height = primary.workAreaSize.height;
    return s;
  } catch {
    return { width: 1400, height: 900 };
  }
}

function saveWindowState(win) {
  if (!windowStatePath || !win || win.isDestroyed()) return;
  try {
    const isMaximized = win.isMaximized();
    const b = isMaximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(windowStatePath, JSON.stringify({
      x: b.x, y: b.y, width: b.width, height: b.height,
      isMaximized,
    }));
  } catch {}
}

function showLoadingScreen() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const html = `
    <html>
    <head><style>
      body {
        margin: 0; background: #0a0e17; color: #e8e0d4;
        font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        overflow: hidden; user-select: none;
      }
      @keyframes shimmer {
        0% { background-position: -200% 0; }
        100% { background-position: 200% 0; }
      }
      .sk {
        background: linear-gradient(90deg, #141c2b 25%, #1c2840 50%, #141c2b 75%);
        background-size: 200% 100%;
        animation: shimmer 1.5s ease-in-out infinite;
        border-radius: 6px;
      }
      .hero { width: 100%; height: 80vh; position: relative; }
      .hero .sk-bg { position: absolute; inset: 0; border-radius: 0; }
      .content { position: absolute; bottom: 15%; left: 4%; display: flex; flex-direction: column; gap: 12px; }
      .rows { margin-top: -5rem; position: relative; z-index: 5; padding: 0 4%; }
      .row { margin-bottom: 2rem; }
      .row-title { width: 150px; height: 20px; margin-bottom: 16px; }
      .cards { display: flex; gap: 16px; overflow: hidden; }
      .card { width: 200px; flex-shrink: 0; }
      .card-poster { width: 100%; aspect-ratio: 2/3; }
      .card-label { width: 70%; height: 12px; margin-top: 8px; }
      .btns { display: flex; gap: 12px; margin-top: 8px; }
    </style></head>
    <body>
      <div class="hero">
        <div class="sk sk-bg"></div>
        <div class="content">
          <div class="sk" style="width:300px;height:40px"></div>
          <div class="sk" style="width:200px;height:16px"></div>
          <div class="sk" style="width:450px;height:16px"></div>
          <div class="sk" style="width:350px;height:16px"></div>
          <div class="btns">
            <div class="sk" style="width:120px;height:44px"></div>
            <div class="sk" style="width:140px;height:44px"></div>
          </div>
        </div>
      </div>
      <div class="rows">
        <div class="row"><div class="sk row-title"></div><div class="cards">${Array(8).fill('<div class="card"><div class="sk card-poster"></div><div class="sk card-label"></div></div>').join('')}</div></div>
        <div class="row"><div class="sk row-title"></div><div class="cards">${Array(8).fill('<div class="card"><div class="sk card-poster"></div><div class="sk card-label"></div></div>').join('')}</div></div>
      </div>
    </body>
    </html>`;
  mainWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
}

function showErrorScreen(message) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const escaped = message.replace(/[<>&"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'})[c]);
  const html = `
    <html>
    <head><style>
      body {
        margin: 0; background: #0a0e17; color: #e8e0d4;
        font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        display: flex; flex-direction: column;
        align-items: center; justify-content: center;
        height: 100vh; user-select: none;
      }
      .icon { font-size: 3rem; margin-bottom: 1rem; }
      .title { font-size: 1.5rem; font-weight: 600; color: #c0392b; margin-bottom: 0.5rem; }
      .msg { font-size: 0.9rem; color: #5c534a; max-width: 500px; text-align: center; word-break: break-word; }
    </style></head>
    <body>
      <div class="icon">&#9888;</div>
      <div class="title">Failed to Start</div>
      <div class="msg">${escaped}</div>
    </body>
    </html>`;
  mainWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
}

function showServerCrashedScreen(code) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const html = `
    <html>
    <head><style>
      body {
        margin: 0; background: #0a0e17; color: #e8e0d4;
        font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        display: flex; flex-direction: column;
        align-items: center; justify-content: center;
        height: 100vh; user-select: none;
      }
      .icon { font-size: 3rem; margin-bottom: 1rem; }
      .title { font-size: 1.5rem; font-weight: 600; color: #c0392b; margin-bottom: 0.5rem; }
      .msg { font-size: 0.9rem; color: #5c534a; margin-bottom: 2rem; }
      .btn {
        padding: 10px 28px; font-size: 1rem; font-weight: 600;
        background: #d4a531; color: #0a0e17; border: none;
        border-radius: 6px; cursor: pointer;
      }
      .btn:hover { background: #e6b84a; }
    </style></head>
    <body>
      <div class="icon">&#9760;</div>
      <div class="title">Server Stopped</div>
      <div class="msg">The server process exited unexpectedly (code ${code !== null ? code : 'unknown'}).</div>
      <button class="btn" onclick="window.close()">Close</button>
    </body>
    </html>`;
  mainWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
}

// Find the app root (where package.json lives)
// In development: sea-flix/
// When packaged: resources/app/ or resources/app.asar
function getAppRoot() {
  if (app.isPackaged) {
    // electron-builder extracts to resources/app.asar.unpacked for native modules
    // but we use extraResources to put our app files in resources/
    return path.join(process.resourcesPath, 'sea-flix');
  }
  return path.resolve(__dirname, '..');
}

// Find a free port
function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

// Wait for the server to be ready
function waitForServer(port, timeout = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    function check() {
      if (Date.now() - start > timeout) {
        return reject(new Error('Server startup timed out'));
      }
      const req = net.createConnection({ port, host: '127.0.0.1' }, () => {
        req.end();
        resolve();
      });
      req.on('error', () => {
        setTimeout(check, 300);
      });
    }
    check();
  });
}

async function startServer() {
  const appRoot = getAppRoot();
  const serverEntry = path.join(appRoot, 'server', 'dist', 'index.js');

  if (!fs.existsSync(serverEntry)) {
    dialog.showErrorBox('SeaFlix Error', `Server entry not found: ${serverEntry}`);
    app.quit();
    return;
  }

  serverPort = await findFreePort();

  // Set environment variables for the server
  // Credentials (TMDB, OpenSubtitles) are read from settings.json by the
  // server — no need to pass them through the environment.
  const env = {
    ...process.env,
    PORT: String(serverPort),
    NODE_ENV: 'production',
    SEAFLIX_USER_DATA: app.getPath('userData'),
    SEAFLIX_RESOURCES_PATH: process.resourcesPath,
  };

  // MEDIA_ROOT is resolved server-side: settings.json -> env.MEDIA_ROOT -> auto-detect.
  // The SetupWizard collects it on first launch when none of those resolve.
  console.log(`Starting server on port ${serverPort}...`);
  console.log(`App root: ${appRoot}`);

  serverProcess = fork(serverEntry, [], {
    cwd: appRoot,
    env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
  });

  serverProcess.stdout.on('data', (data) => {
    console.log(`[server] ${data.toString().trim()}`);
  });

  serverProcess.stderr.on('data', (data) => {
    console.error(`[server] ${data.toString().trim()}`);
  });

  serverProcess.on('exit', (code) => {
    console.log(`Server exited with code ${code}`);
    serverProcess = null;
    if (!appIsQuitting && serverReady && mainWindow && !mainWindow.isDestroyed()) {
      showServerCrashedScreen(code);
    }
  });

  await waitForServer(serverPort);
  console.log('Server is ready!');
  serverReady = true;
}

function killServer() {
  if (!serverProcess) return;
  const pid = serverProcess.pid;
  const proc = serverProcess;
  serverProcess = null;

  // Try graceful shutdown via IPC
  try {
    if (proc.connected) {
      proc.send({ type: 'shutdown' });
    }
  } catch {}

  // Force kill after 3 seconds if still alive
  const forceKillTimeout = setTimeout(() => {
    try {
      if (process.platform === 'win32') {
        execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'pipe', timeout: 5000 });
      } else {
        process.kill(pid, 'SIGKILL');
      }
    } catch {}
  }, 3000);

  proc.on('exit', () => {
    clearTimeout(forceKillTimeout);
  });
}

function createWindow() {
  const wState = loadWindowState();

  mainWindow = new BrowserWindow({
    width: wState.width,
    height: wState.height,
    x: wState.x,
    y: wState.y,
    minWidth: 800,
    minHeight: 600,
    title: 'SeaFlix',
    icon: path.join(getAppRoot(), 'icon.ico'),
    backgroundColor: '#0a0e17',
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  if (wState.isMaximized) mainWindow.maximize();

  // Remove menu bar for cleaner look
  mainWindow.setMenuBarVisibility(false);

  const persistBounds = () => saveWindowState(mainWindow);
  mainWindow.on('resize', persistBounds);
  mainWindow.on('move', persistBounds);
  mainWindow.on('maximize', persistBounds);
  mainWindow.on('unmaximize', persistBounds);

  // Keyboard shortcuts
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    // F11: toggle fullscreen
    if (input.key === 'F11') {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
      event.preventDefault();
    }
    // Alt+Left: navigate back
    if (input.key === 'ArrowLeft' && input.alt && !input.ctrl && !input.shift) {
      if (mainWindow.webContents.canGoBack()) mainWindow.webContents.goBack();
      event.preventDefault();
    }
    // Alt+Right: navigate forward
    if (input.key === 'ArrowRight' && input.alt && !input.ctrl && !input.shift) {
      if (mainWindow.webContents.canGoForward()) mainWindow.webContents.goForward();
      event.preventDefault();
    }
  });

  // Mouse back/forward buttons (Windows app-command)
  mainWindow.on('app-command', (e, cmd) => {
    if (cmd === 'browser-backward' && mainWindow.webContents.canGoBack()) {
      mainWindow.webContents.goBack();
    }
    if (cmd === 'browser-forward' && mainWindow.webContents.canGoForward()) {
      mainWindow.webContents.goForward();
    }
  });

  // Open external links in the system browser instead of Electron
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  if (!gotTheLock) return;

  windowStatePath = path.join(app.getPath('userData'), 'window-state.json');

  createWindow();
  showLoadingScreen();

  try {
    await startServer();
    mainWindow.loadURL(`http://127.0.0.1:${serverPort}`);
    mainWindow.webContents.once('did-finish-load', () => {
      mainWindow.webContents.navigationHistory.clear();
    });
  } catch (err) {
    showErrorScreen(err.message);
  }
});

app.on('window-all-closed', () => {
  killServer();
  app.quit();
});

app.on('before-quit', () => {
  appIsQuitting = true;
  killServer();
});
