import { spawn, ChildProcess } from 'child_process';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { metrics } from './metricsService.js';

const CADDY_EXE = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData/Local'),
  'Microsoft/WinGet/Packages/CaddyServer.Caddy_Microsoft.Winget.Source_8wekyb3d8bbwe/caddy.exe'
);

// Caddyfile lives next to server/ in the project root
const PROJECT_ROOT = path.resolve(import.meta.dirname, '../../..');
const CADDYFILE = path.join(PROJECT_ROOT, 'Caddyfile');

let caddyProcess: ChildProcess | null = null;
let lastError: string | null = null;

function isInstalled(): boolean {
  return fs.existsSync(CADDY_EXE);
}

function hasCaddyfile(): boolean {
  return fs.existsSync(CADDYFILE);
}

function isRunning(): boolean {
  return caddyProcess !== null && caddyProcess.exitCode === null;
}

export const proxyService = {
  getStatus() {
    return {
      installed: isInstalled(),
      hasCaddyfile: hasCaddyfile(),
      running: isRunning(),
      pid: caddyProcess?.pid || null,
      lastError,
      url: 'http://seaflix',
    };
  },

  start(): { ok: boolean; message: string } {
    if (isRunning()) {
      return { ok: true, message: 'Proxy is already running' };
    }
    if (!isInstalled()) {
      return { ok: false, message: 'Caddy not found. Install with: winget install CaddyServer.Caddy' };
    }
    if (!hasCaddyfile()) {
      return { ok: false, message: `Caddyfile not found at ${CADDYFILE}` };
    }

    lastError = null;

    try {
      caddyProcess = spawn(CADDY_EXE, ['run', '--config', CADDYFILE], {
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: false,
      });

      const parseCaddyLog = (raw: string, level: 'info' | 'warn') => {
        for (const line of raw.split('\n')) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const j = JSON.parse(trimmed);
            // Build human-readable message
            const parts: string[] = [];
            if (j.msg) parts.push(j.msg);
            if (j.logger) parts.push(`[${j.logger}]`);
            if (j.err_trace) parts.push(`→ ${j.err_trace}`);
            if (j.request?.host) parts.push(`host=${j.request.host}`);
            if (j.request?.uri) parts.push(`uri=${j.request.uri}`);
            if (j.status) parts.push(`status=${j.status}`);
            const readable = parts.join(' ');
            const logLevel = j.level === 'error' ? 'warn' : level;
            metrics.log(logLevel, 'proxy', readable || trimmed);
            if (j.level === 'error') lastError = readable;
          } catch {
            metrics.log(level, 'proxy', trimmed);
          }
        }
      };

      caddyProcess.stdout?.on('data', (data: Buffer) => {
        parseCaddyLog(data.toString(), 'info');
      });

      caddyProcess.stderr?.on('data', (data: Buffer) => {
        parseCaddyLog(data.toString(), 'warn');
      });

      caddyProcess.on('exit', (code) => {
        metrics.log('info', 'proxy', `Caddy exited with code ${code}`);
        caddyProcess = null;
      });

      caddyProcess.on('error', (err) => {
        lastError = err.message;
        metrics.log('error', 'proxy', `Caddy error: ${err.message}`);
        caddyProcess = null;
      });

      metrics.log('info', 'proxy', 'Caddy reverse proxy started');
      return { ok: true, message: 'Proxy started — http://seaflix is now available' };
    } catch (err) {
      lastError = String(err);
      return { ok: false, message: `Failed to start: ${err}` };
    }
  },

  stop(): { ok: boolean; message: string } {
    if (!isRunning() || !caddyProcess) {
      return { ok: true, message: 'Proxy is not running' };
    }

    try {
      caddyProcess.kill();
      caddyProcess = null;
      lastError = null;
      metrics.log('info', 'proxy', 'Caddy reverse proxy stopped');
      return { ok: true, message: 'Proxy stopped' };
    } catch (err) {
      return { ok: false, message: `Failed to stop: ${err}` };
    }
  },
};
