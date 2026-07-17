const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage } = require('electron');
const { spawn, execSync } = require('child_process');
const path = require('path');
const net = require('net');
const fs = require('fs');

let mainWindow = null;
let tray = null;
let appQuitting = false;
let serverProcess = null;
let statusPollInterval = null;
let windowStatePath = null;
const SERVER_PORT = 3001;
const PROJECT_ROOT = path.resolve(__dirname, '..');

function loadWindowState() {
  if (!windowStatePath) return { width: 1200, height: 800 };
  try {
    const raw = fs.readFileSync(windowStatePath, 'utf8');
    const s = JSON.parse(raw);
    if (typeof s.width === 'number' && typeof s.height === 'number') return s;
  } catch {}
  return { width: 1200, height: 800 };
}

function saveWindowState(win) {
  if (!windowStatePath) return;
  try {
    const b = win.getBounds();
    fs.writeFileSync(windowStatePath, JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height }));
  } catch {}
}

// Check if the SeaFlix server is reachable
function checkServer(port, timeout = 2000) {
  return new Promise((resolve) => {
    const start = Date.now();
    function check() {
      if (Date.now() - start > timeout) return resolve(false);
      const conn = net.createConnection({ port, host: '127.0.0.1' }, () => {
        conn.end();
        resolve(true);
      });
      conn.on('error', () => setTimeout(check, 200));
    }
    check();
  });
}

// Kill whatever is on the port (Windows-specific with Unix fallback)
function killProcessOnPort(port) {
  try {
    if (process.platform === 'win32') {
      const output = execSync(
        `powershell -Command "(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue).OwningProcess"`,
        { encoding: 'utf-8', timeout: 5000 }
      ).trim();
      const pids = [...new Set(output.split(/\r?\n/).map(s => s.trim()).filter(Boolean))];
      for (const pid of pids) {
        if (pid && pid !== '0') {
          try {
            execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'pipe', timeout: 5000 });
            console.log(`Killed PID ${pid}`);
          } catch (e) {
            console.warn(`Failed to kill PID ${pid}:`, e.message);
          }
        }
      }
    } else {
      try {
        const output = execSync(`lsof -ti:${port}`, { encoding: 'utf-8', timeout: 5000 }).trim();
        for (const pid of output.split(/\s+/).filter(Boolean)) {
          try { process.kill(parseInt(pid), 'SIGTERM'); } catch {}
        }
      } catch {}
    }
  } catch (e) {
    console.warn('killProcessOnPort error:', e.message);
  }
}

function startPolling(intervalMs) {
  if (statusPollInterval) clearInterval(statusPollInterval);
  statusPollInterval = setInterval(async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const up = await checkServer(SERVER_PORT, 1500);
    mainWindow.webContents.send('server-status', up);
  }, intervalMs || 2000);
}

function createWindow() {
  const wState = loadWindowState();

  mainWindow = new BrowserWindow({
    width: wState.width,
    height: wState.height,
    x: wState.x,
    y: wState.y,
    minWidth: 700,
    minHeight: 500,
    title: 'Engine Room',
    icon: path.resolve(PROJECT_ROOT, 'Pirate Flag.webp'),
    backgroundColor: '#0a0e17',
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, 'shell.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // System tray
  const iconPath = path.resolve(PROJECT_ROOT, 'Pirate Flag.webp');
  let trayIcon;
  try {
    trayIcon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  } catch {
    trayIcon = nativeImage.createEmpty();
  }
  tray = new Tray(trayIcon);
  tray.setToolTip('Engine Room');

  const trayMenu = Menu.buildFromTemplate([
    { label: 'Show Engine Room', click: () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } } },
    { type: 'separator' },
    { label: 'Quit', click: () => { appQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(trayMenu);
  tray.on('click', () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } });

  const persistBounds = () => { if (mainWindow && !mainWindow.isDestroyed()) saveWindowState(mainWindow); };
  mainWindow.on('resize', persistBounds);
  mainWindow.on('move', persistBounds);

  mainWindow.on('focus', () => { startPolling(2000); });
  mainWindow.on('blur', () => { startPolling(8000); });

  mainWindow.on('close', (e) => {
    if (!appQuitting) {
      e.preventDefault();
      mainWindow.hide();
      if (tray) tray.setToolTip('Engine Room (running in background)');
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Start polling at 2-second interval
  startPolling(2000);

  // Do an immediate check
  checkServer(SERVER_PORT, 1500).then(up => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('server-status', up);
    }
  });
}

// Start the SeaFlix server
async function startServer() {
  if (serverProcess) return;

  // If something is already on the port, kill it first
  const alreadyUp = await checkServer(SERVER_PORT, 1000);
  if (alreadyUp) {
    console.log('Port occupied — killing existing process...');
    killProcessOnPort(SERVER_PORT);
    // Wait for port to free
    await new Promise(resolve => setTimeout(resolve, 2000));
  }

  console.log('Starting SeaFlix server...');
  serverProcess = spawn('node', ['--import', 'tsx', 'server/src/index.ts'], {
    cwd: PROJECT_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: true,
    windowsHide: true,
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
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('server-status', false);
    }
  });
}

// Stop the server — kill whatever is on the port
async function stopServer() {
  console.log('Stopping SeaFlix server...');

  // If we spawned it, kill the child tree
  if (serverProcess) {
    const pid = serverProcess.pid;
    serverProcess = null; // clear first so exit handler doesn't race
    if (process.platform === 'win32') {
      try { execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'pipe', timeout: 5000 }); } catch {}
    } else {
      try { process.kill(pid, 'SIGTERM'); } catch {}
    }
  }

  // Also kill anything else on the port (in case it was started externally)
  killProcessOnPort(SERVER_PORT);
}

// Restart the server — stop then start
async function restartServer() {
  console.log('Restarting SeaFlix server...');
  await stopServer();
  // Wait for port to fully release
  await new Promise(resolve => setTimeout(resolve, 2000));
  await startServer();
}

// IPC handlers
ipcMain.on('start-server', () => startServer());
ipcMain.on('stop-server', () => stopServer());
ipcMain.on('restart-server', () => restartServer());
ipcMain.handle('get-server-port', () => SERVER_PORT);
ipcMain.handle('check-server-now', () => checkServer(SERVER_PORT, 1500));
ipcMain.on('set-title', (_event, title) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle(title);
});

app.whenReady().then(() => {
  windowStatePath = path.join(app.getPath('userData'), 'window-state.json');
  createWindow();
});

app.on('window-all-closed', () => {
  if (statusPollInterval) clearInterval(statusPollInterval);
  if (tray) { tray.destroy(); tray = null; }
  app.quit();
});

app.on('before-quit', () => {
  appQuitting = true;
  stopServer();
  if (statusPollInterval) clearInterval(statusPollInterval);
  if (tray) { tray.destroy(); tray = null; }
});
