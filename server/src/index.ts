import path from 'path';
import fs from 'fs';
import net from 'net';
import { execSync } from 'child_process';
import express from 'express';
import compression from 'compression';
import cors from 'cors';
import { config, refreshConfig } from './config.js';
import { settingsEvents } from './services/settingsService.js';
import { libraryRouter } from './routes/library.js';
import { streamRouter } from './routes/stream.js';
import { subtitlesRouter } from './routes/subtitles.js';
import { progressRouter } from './routes/progress.js';
import { searchRouter } from './routes/search.js';
import { youtubeRouter } from './routes/youtube.js';
import { scanLibrary } from './scanner/index.js';
import { startWatcher, stopWatcher } from './services/watcherService.js';
import { flushProgress } from './services/progressService.js';
import { dashboardRouter } from './routes/dashboard.js';
import { compressionRouter } from './routes/compression.js';
import { controlRouter } from './routes/control.js';
import { tmdbImageRouter } from './routes/tmdbImage.js';
import { scanStatusRouter } from './routes/scanStatus.js';
import { debugRouter } from './routes/debug.js';
import { settingsRouter } from './routes/settings.js';
import { metrics } from './services/metricsService.js';
import { compressionService } from './services/compressionService.js';
import { controlService } from './services/controlService.js';
import { proxyService } from './services/proxyService.js';
import { pruneCache } from './tmdb/cache.js';
import { warmUp as ollamaWarmUp } from './ollama/client.js';
import type { Server } from 'http';

const app = express();
let server: Server | null = null;
const openConnections = new Set<import('net').Socket>();
app.use(compression({
  filter: (req, res) => {
    // Don't compress SSE streams — they need to flush immediately
    if (res.getHeader('Content-Type') === 'text/event-stream') return false;
    return compression.filter(req, res);
  },
}));
app.use(cors());
app.use(express.json());

// Serve the background water video
const projectRoot = path.resolve(import.meta.dirname, '..', '..');
app.use('/assets', express.static(projectRoot, { maxAge: '7d' }));

app.use('/api/library', libraryRouter);
app.use('/api/stream', streamRouter);
app.use('/api/subtitles', subtitlesRouter);
app.use('/api/progress', progressRouter);
app.use('/api/search', searchRouter);
app.use('/api/youtube', youtubeRouter);
app.use('/dashboard', dashboardRouter);
app.use('/api/compression', compressionRouter);
app.use('/api/control', controlRouter);
app.use('/api/tmdb-image', tmdbImageRouter);
app.use('/api/scan-status', scanStatusRouter);
app.use('/api/debug', debugRouter);
app.use('/api/settings', settingsRouter);

// Global error handler — catches unhandled errors thrown from any route
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[unhandled route error]', err);
  metrics.log('error', 'server', `Unhandled error: ${err?.message || err}`);
  if (!res.headersSent) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// In production/Electron mode, serve the built client
const clientDist = path.resolve(projectRoot, 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist, {
    maxAge: '7d',
    setHeaders: (res, filePath) => {
      // Don't cache HTML — it references hashed assets so must always be fresh
      if (filePath.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  }));
  // SPA fallback: serve index.html for any non-API route
  app.get('*', (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

// Kill any existing server on our port before starting
async function killExistingServer(port: number): Promise<void> {
  // First check if the port is actually in use
  const inUse = await new Promise<boolean>((resolve) => {
    const conn = net.createConnection({ port, host: '127.0.0.1' }, () => {
      conn.end();
      resolve(true);
    });
    conn.on('error', () => resolve(false));
  });

  if (!inUse) return;

  console.log(`Port ${port} is in use — killing existing server...`);

  try {
    if (process.platform === 'win32') {
      // Find PIDs listening on the port via netstat (faster than PowerShell)
      const output = execSync(
        `netstat -ano | findstr ":${port}" | findstr "LISTENING"`,
        { encoding: 'utf-8', timeout: 5000 }
      ).trim();
      // Each line: "  TCP    0.0.0.0:3001    0.0.0.0:0    LISTENING    12345"
      const pids = [...new Set(
        output.split(/\r?\n/).map(line => line.trim().split(/\s+/).pop()).filter(Boolean)
      )];
      for (const pid of pids) {
        if (pid && pid !== String(process.pid)) {
          try {
            execSync(`taskkill /PID ${pid} /F`, { stdio: 'pipe', timeout: 5000 });
            console.log(`Killed process ${pid}`);
          } catch {}
        }
      }
    } else {
      // Unix: use lsof to find the PID
      try {
        const output = execSync(`lsof -ti:${port}`, { encoding: 'utf-8', timeout: 5000 }).trim();
        const pids = output.split(/\s+/).filter(Boolean);
        for (const pid of pids) {
          if (pid !== String(process.pid)) {
            try { process.kill(parseInt(pid), 'SIGTERM'); } catch {}
          }
        }
      } catch {}
    }

    // Wait for the port to be freed
    await new Promise<void>((resolve) => {
      let attempts = 0;
      const check = () => {
        if (attempts++ > 20) { resolve(); return; } // give up after 4s
        const conn = net.createConnection({ port, host: '127.0.0.1' }, () => {
          conn.end();
          setTimeout(check, 200);
        });
        conn.on('error', () => resolve());
      };
      check();
    });

    console.log('Previous server stopped');
  } catch (err) {
    console.warn('Could not kill existing server:', err);
  }
}

async function start() {
  await killExistingServer(config.port);

  console.log('SeaFlix server starting...');
  console.log(`Media root: ${config.mediaRoot}`);
  metrics.log('info', 'server', 'SeaFlix server starting...');
  metrics.log('info', 'server', `Media root: ${config.mediaRoot}`);

  pruneCache();
  await scanLibrary();

  // Register scheduled scan callback
  controlService.setScanCallback(scanLibrary);

  startWatcher();

  // Live-apply settings changes from PATCH /api/settings so users don't have
  // to restart after running SetupWizard or editing SettingsPage. We mutate
  // the live config object in place (see refreshConfig comment) and then
  // surgically restart whichever subsystems care about the diff.
  //
  // Coalescing rescan runner: at most one scanLibrary() runs at a time, but a
  // change that lands while a scan is in flight sets `rescanPending` so the
  // loop runs one more pass with the latest config — no dropped changes (the
  // earlier version skipped the second PATCH entirely).
  let rescanInFlight: Promise<void> | null = null;
  let rescanPending = false;
  let watcherNeedsRestart = false;

  async function triggerRescan(reason: string) {
    if (rescanInFlight) {
      rescanPending = true;
      return;
    }
    do {
      rescanPending = false;
      rescanInFlight = scanLibrary();
      try {
        await rescanInFlight;
      } catch (err) {
        metrics.log('error', 'settings', `Rescan (${reason}) failed: ${err}`);
      } finally {
        rescanInFlight = null;
      }
    } while (rescanPending);

    if (watcherNeedsRestart) {
      watcherNeedsRestart = false;
      startWatcher();
    }
  }

  settingsEvents.on('change', () => {
    const diff = refreshConfig();
    const changedFields = Object.entries(diff)
      .filter(([, v]) => v !== false && v !== undefined)
      .map(([k]) => k);
    metrics.log('info', 'settings', `Settings changed: ${changedFields.join(', ') || '(no live-applicable fields)'}`);

    if (diff.portChanged) {
      metrics.log('warn', 'settings', 'server.port changed but server is already bound — restart required to apply');
    }

    if (diff.mediaRoot !== false) {
      metrics.log('info', 'settings', `mediaRoot → ${diff.mediaRoot}; restarting watcher + rescanning library`);
      stopWatcher();
      watcherNeedsRestart = true;
      void triggerRescan('mediaRoot change');
      return;
    }

    if (diff.tmdbApiKey) {
      // No path change — just enrich with the new key. The library/scanner
      // re-reads config.tmdbApiKey each call, so the new key is already live;
      // a rescan refreshes posters/metadata for items that were missed before.
      metrics.log('info', 'settings', 'TMDB key changed; re-running enrichment via library rescan');
      void triggerRescan('TMDB key change');
    }

    // OpenSubtitles cred changes need no action — the service reads
    // config.openSubtitles by reference each call, picks up new values
    // on the next subtitle search/download.
  });

  // Auto-start reverse proxy
  const proxyResult = proxyService.start();
  if (proxyResult.ok) {
    console.log(`Reverse proxy: ${proxyResult.message}`);
  } else {
    console.warn(`Reverse proxy skipped: ${proxyResult.message}`);
  }

  server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`SeaFlix server running on http://0.0.0.0:${config.port}`);
    metrics.log('info', 'server', `Server running on http://0.0.0.0:${config.port}`);
    metrics.log('info', 'server', `Dashboard: http://localhost:${config.port}/dashboard`);
  });

  // Preload the Ollama model so the first anime season-resolution call isn't a cold start.
  // Fire-and-forget; warmUp no-ops safely if Ollama is unavailable.
  void ollamaWarmUp();

  // Track open connections so we can destroy them on shutdown
  server.on('connection', (socket) => {
    openConnections.add(socket);
    socket.on('close', () => openConnections.delete(socket));
  });
}

function shutdown() {
  console.log('Shutting down...');
  flushProgress();
  metrics.flushAccessStats();
  metrics.flushServerStats();
  metrics.destroy();
  compressionService.destroy();
  controlService.destroy();
  proxyService.stop();
  stopWatcher();

  if (server) {
    // Destroy all open connections (SSE, keep-alive, etc.) so the port releases immediately
    for (const socket of openConnections) {
      socket.destroy();
    }
    openConnections.clear();

    server.close(() => {
      console.log('Server closed');
      process.exit(0);
    });
    // Force exit after 2s if something still hangs
    setTimeout(() => process.exit(0), 2000);
  } else {
    process.exit(0);
  }
}

start().catch(console.error);

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('message', (msg: any) => {
  if (msg && msg.type === 'shutdown') shutdown();
});
