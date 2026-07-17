// Server control service: health checks, disk usage, connected clients, bandwidth limits,
// recently added files, scheduled scans, and cache management.

import os from 'os';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { config } from '../config.js';
import { metrics } from './metricsService.js';
import { libraryService } from './libraryService.js';
import { atomicWriteSync } from '../utils/atomicWrite.js';
import { loadVersioned, toVersionedJSON } from '../utils/versionedData.js';
import { detectEncoder } from '../utils/encoderDetection.js';

// --- Types ---

export interface DiskInfo {
  mediaRoot: string;
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  mediaUsedBytes: number;
}

export interface ClientInfo {
  ip: string;
  connectedAt: number;
  activeStreams: number;
  totalBytesSent: number;
  userAgent?: string;
}

export interface RecentFile {
  fileName: string;
  relativePath: string;
  type: 'movie' | 'tvshow';
  addedAt: number;
  sizeMB: number;
}

export interface HealthCheck {
  status: 'ok' | 'warn' | 'error';
  label: string;
  detail: string;
}

export interface BandwidthConfig {
  perStreamLimitMbps: number; // 0 = unlimited
  totalLimitMbps: number;     // 0 = unlimited
}

export interface ControlState {
  uptime: { session: number; total: number };
  disk: DiskInfo | null;
  clients: ClientInfo[];
  recentFiles: RecentFile[];
  health: HealthCheck[];
  bandwidth: BandwidthConfig;
  scheduledScan: { enabled: boolean; intervalHours: number; nextRunAt: number | null };
  transcodes: TranscodeDetail[];
}

export interface TranscodeDetail {
  streamId: string;
  mediaName: string;
  mode: string;
  codec: string;
  startedAt: number;
  bytesSent: number;
  pid: number;
}

// --- Persistence ---

const BANDWIDTH_FILE = path.join(config.dataDir, 'bandwidth.json');
const SCHEDULE_FILE = path.join(config.dataDir, 'scan-schedule.json');
const RECENT_FILE = path.join(config.dataDir, 'recent-files.json');
const BANDWIDTH_VERSION = 1;
const SCHEDULE_VERSION = 1;
const RECENT_VERSION = 1;

class ControlService {
  private recentFiles: RecentFile[] = [];
  private bandwidth: BandwidthConfig = { perStreamLimitMbps: 0, totalLimitMbps: 0 };
  private scheduledScan = { enabled: false, intervalHours: 6, nextRunAt: null as number | null };
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private diskCache: DiskInfo | null = null;
  private diskPollTimer: ReturnType<typeof setInterval> | null = null;
  private clientTracker = new Map<string, { connectedAt: number; userAgent?: string }>();
  private transcodes = new Map<string, TranscodeDetail>();
  private scanCallback: (() => Promise<void>) | null = null;

  // FFmpeg/ffprobe cached info
  private ffmpegVersion: string | null = null;
  private ffprobeVersion: string | null = null;
  private encoderName: string = detectEncoder();

  constructor() {
    this.loadBandwidth();
    this.loadSchedule();
    this.loadRecentFiles();
    this.pollDisk();
    this.diskPollTimer = setInterval(() => this.pollDisk(), 30000);
    this.detectFfmpeg();
  }

  // --- Disk usage ---

  private pollDisk() {
    const root = config.mediaRoot;
    if (process.platform === 'win32') {
      // Use PowerShell to get drive info
      const driveLetter = root.match(/^([A-Za-z]):/)?.[1] || 'C';
      const cmd = `(Get-PSDrive ${driveLetter} -ErrorAction SilentlyContinue | Select-Object Used,Free | ConvertTo-Json)`;
      execFile('powershell.exe', ['-NoProfile', '-NoLogo', '-Command', cmd],
        { timeout: 15000, windowsHide: true }, (err, stdout) => {
          if (err) return;
          try {
            const d = JSON.parse(stdout.trim());
            const used = d.Used || 0;
            const free = d.Free || 0;
            this.diskCache = {
              mediaRoot: root,
              totalBytes: used + free,
              usedBytes: used,
              freeBytes: free,
              mediaUsedBytes: this.estimateMediaSize(),
            };
          } catch (e: any) { metrics.log('warn', 'control', e?.message || 'failed to parse disk info'); }
        });
    } else {
      execFile('df', ['-B1', '--output=size,used,avail', root],
        { timeout: 5000 }, (err, stdout) => {
          if (err) return;
          const lines = stdout.trim().split('\n');
          if (lines.length < 2) return;
          const parts = lines[1].trim().split(/\s+/);
          if (parts.length >= 3) {
            this.diskCache = {
              mediaRoot: root,
              totalBytes: parseInt(parts[0]),
              usedBytes: parseInt(parts[1]),
              freeBytes: parseInt(parts[2]),
              mediaUsedBytes: this.estimateMediaSize(),
            };
          }
        });
    }
  }

  private estimateMediaSize(): number {
    try {
      const snap = libraryService.getSnapshot();
      if (!snap) return 0;
      let total = 0;
      for (const m of snap.movies || []) total += (m.fileSizeMB || 0) * 1048576;
      for (const s of snap.tvShows || []) {
        for (const sea of s.seasons || []) {
          for (const ep of sea.episodes || []) total += (ep.fileSizeMB || 0) * 1048576;
        }
      }
      return total;
    } catch (e: any) { metrics.log('warn', 'control', e?.message || 'failed to estimate media size'); return 0; }
  }

  getDisk(): DiskInfo | null { return this.diskCache; }

  // --- Client tracking ---

  trackClient(ip: string, userAgent?: string) {
    if (!this.clientTracker.has(ip)) {
      this.clientTracker.set(ip, { connectedAt: Date.now(), userAgent });
    }
  }

  removeClient(ip: string) {
    // Don't remove — keep track until they disconnect all streams
  }

  getClients(): ClientInfo[] {
    const streamsByIp = new Map<string, { count: number; bytes: number }>();
    // Get stream info from metrics
    const snap = metrics.getSnapshot();
    for (const s of snap.activeStreams) {
      // We'll track IP via the streamId which we set to include IP
      const ip = (s as any).clientIp || 'unknown';
      const existing = streamsByIp.get(ip) || { count: 0, bytes: 0 };
      existing.count++;
      existing.bytes += s.bytesSent;
      streamsByIp.set(ip, existing);
    }

    const clients: ClientInfo[] = [];
    for (const [ip, info] of this.clientTracker) {
      const streams = streamsByIp.get(ip) || { count: 0, bytes: 0 };
      clients.push({
        ip,
        connectedAt: info.connectedAt,
        activeStreams: streams.count,
        totalBytesSent: streams.bytes,
        userAgent: info.userAgent,
      });
    }
    return clients;
  }

  clearInactiveClients() {
    // Remove clients with no active streams that connected over 5 min ago
    const now = Date.now();
    const snap = metrics.getSnapshot();
    const activeIps = new Set(snap.activeStreams.map((s: any) => s.clientIp || 'unknown'));
    for (const [ip, info] of this.clientTracker) {
      if (!activeIps.has(ip) && now - info.connectedAt > 300000) {
        this.clientTracker.delete(ip);
      }
    }
  }

  // --- Transcode tracking ---

  registerTranscode(detail: TranscodeDetail) {
    this.transcodes.set(detail.streamId, detail);
  }

  unregisterTranscode(streamId: string) {
    this.transcodes.delete(streamId);
  }

  getTranscodes(): TranscodeDetail[] {
    return Array.from(this.transcodes.values());
  }

  // --- Recently added ---

  addRecentFile(file: RecentFile) {
    this.recentFiles.unshift(file);
    if (this.recentFiles.length > 50) this.recentFiles.length = 50;
    this.saveRecentFiles();
  }

  getRecentFiles(): RecentFile[] {
    return this.recentFiles.slice(0, 20);
  }

  private loadRecentFiles() {
    this.recentFiles = loadVersioned<RecentFile[]>({
      filePath: RECENT_FILE,
      currentVersion: RECENT_VERSION,
      defaultValue: [],
    });
  }

  private saveRecentFiles() {
    try {
      atomicWriteSync(RECENT_FILE, toVersionedJSON(this.recentFiles, RECENT_VERSION));
    } catch (err) {
      metrics.log('warn', 'control', `Failed to save recent files: ${err}`);
    }
  }

  // --- Bandwidth ---

  getBandwidth(): BandwidthConfig { return { ...this.bandwidth }; }

  setBandwidth(cfg: Partial<BandwidthConfig>) {
    if (cfg.perStreamLimitMbps !== undefined) this.bandwidth.perStreamLimitMbps = Math.max(0, cfg.perStreamLimitMbps);
    if (cfg.totalLimitMbps !== undefined) this.bandwidth.totalLimitMbps = Math.max(0, cfg.totalLimitMbps);
    this.saveBandwidth();
    metrics.log('info', 'control', `Bandwidth limits updated: per-stream=${this.bandwidth.perStreamLimitMbps}Mbps, total=${this.bandwidth.totalLimitMbps}Mbps`);
  }

  private loadBandwidth() {
    const loaded = loadVersioned<Partial<BandwidthConfig>>({
      filePath: BANDWIDTH_FILE,
      currentVersion: BANDWIDTH_VERSION,
      defaultValue: {},
    });
    this.bandwidth = { ...this.bandwidth, ...loaded };
  }

  private saveBandwidth() {
    try { atomicWriteSync(BANDWIDTH_FILE, toVersionedJSON(this.bandwidth, BANDWIDTH_VERSION)); } catch (err) {
      metrics.log('warn', 'control', `Failed to save bandwidth config: ${err}`);
    }
  }

  // --- Scheduled scan ---

  setScanCallback(cb: () => Promise<void>) {
    this.scanCallback = cb;
    this.scheduleNextScan();
  }

  getSchedule() { return { ...this.scheduledScan }; }

  setSchedule(enabled: boolean, intervalHours: number) {
    this.scheduledScan.enabled = enabled;
    this.scheduledScan.intervalHours = Math.max(1, Math.min(168, intervalHours));
    this.saveSchedule();
    this.scheduleNextScan();
    metrics.log('info', 'control', enabled
      ? `Scheduled scan enabled: every ${this.scheduledScan.intervalHours}h`
      : 'Scheduled scan disabled');
  }

  private scheduleNextScan() {
    if (this.scanTimer) { clearTimeout(this.scanTimer); this.scanTimer = null; }
    if (!this.scheduledScan.enabled || !this.scanCallback) {
      this.scheduledScan.nextRunAt = null;
      return;
    }
    const ms = this.scheduledScan.intervalHours * 3600000;
    this.scheduledScan.nextRunAt = Date.now() + ms;
    this.scanTimer = setTimeout(async () => {
      metrics.log('info', 'control', 'Running scheduled library scan...');
      try {
        await this.scanCallback!();
        metrics.log('info', 'control', 'Scheduled scan complete');
      } catch (err) {
        metrics.log('error', 'control', `Scheduled scan failed: ${err}`);
      }
      this.scheduleNextScan();
    }, ms);
  }

  private loadSchedule() {
    const data = loadVersioned<{ enabled?: boolean; intervalHours?: number }>({
      filePath: SCHEDULE_FILE,
      currentVersion: SCHEDULE_VERSION,
      defaultValue: {},
    });
    this.scheduledScan.enabled = !!data.enabled;
    this.scheduledScan.intervalHours = data.intervalHours || 6;
  }

  private saveSchedule() {
    try { atomicWriteSync(SCHEDULE_FILE, toVersionedJSON(this.scheduledScan, SCHEDULE_VERSION)); } catch (err) {
      metrics.log('warn', 'control', `Failed to save scan schedule: ${err}`);
    }
  }

  // --- Health checks ---

  getHealthChecks(): HealthCheck[] {
    const checks: HealthCheck[] = [];

    // FFmpeg
    checks.push({
      status: this.ffmpegVersion ? 'ok' : 'error',
      label: 'FFmpeg',
      detail: this.ffmpegVersion || 'Not found',
    });

    // Encoder
    checks.push({
      status: this.encoderName !== 'software' ? 'ok' : 'warn',
      label: 'Video Encoder',
      detail: this.encoderName === 'software' ? 'Software (slow)' : this.encoderName.toUpperCase(),
    });

    // Disk space
    if (this.diskCache) {
      const freePct = this.diskCache.totalBytes > 0
        ? Math.round(this.diskCache.freeBytes / this.diskCache.totalBytes * 100)
        : 0;
      checks.push({
        status: freePct > 10 ? 'ok' : freePct > 5 ? 'warn' : 'error',
        label: 'Disk Space',
        detail: `${freePct}% free (${(this.diskCache.freeBytes / 1073741824).toFixed(1)} GB)`,
      });
    }

    // Media root accessible
    checks.push({
      status: fs.existsSync(config.mediaRoot) ? 'ok' : 'error',
      label: 'Media Root',
      detail: fs.existsSync(config.mediaRoot) ? 'Accessible' : 'NOT FOUND',
    });

    // TMDB API
    checks.push({
      status: config.tmdbApiKey && config.tmdbApiKey !== 'YOUR_KEY_HERE' ? 'ok' : 'warn',
      label: 'TMDB API',
      detail: config.tmdbApiKey && config.tmdbApiKey !== 'YOUR_KEY_HERE' ? 'Configured' : 'Not configured',
    });

    // Node.js
    checks.push({
      status: 'ok',
      label: 'Node.js',
      detail: process.version,
    });

    // Platform
    checks.push({
      status: 'ok',
      label: 'Platform',
      detail: `${os.type()} ${os.release()} (${os.arch()})`,
    });

    return checks;
  }

  private detectFfmpeg() {
    // Async version detection — encoder already resolved via detectEncoder() at field init
    execFile(config.ffmpegPath, ['-version'], { timeout: 10000, windowsHide: true }, (err, stdout) => {
      if (err) { this.ffmpegVersion = null; return; }
      const match = stdout.match(/ffmpeg version (\S+)/);
      this.ffmpegVersion = match ? match[1] : 'installed';
    });
  }

  // --- Cache management ---

  clearTranscodeCache(): { deleted: number; freedBytes: number } {
    // Find and remove .seaflix-temp.mp4 files in the media root
    let deleted = 0;
    let freedBytes = 0;

    const walkForTemp = (dir: string) => {
      try {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walkForTemp(fullPath);
          } else if (entry.name.endsWith('.seaflix-temp.mp4')) {
            try {
              const stat = fs.statSync(fullPath);
              fs.unlinkSync(fullPath);
              deleted++;
              freedBytes += stat.size;
            } catch (e: any) { metrics.log('warn', 'control', e?.message || 'failed to delete temp file'); }
          }
        }
      } catch (e: any) { metrics.log('warn', 'control', e?.message || 'failed to read directory for temp cleanup'); }
    };

    walkForTemp(config.mediaRoot);
    if (deleted > 0) {
      metrics.log('info', 'control', `Cleared ${deleted} temp files (${(freedBytes / 1048576).toFixed(1)} MB)`);
    } else {
      metrics.log('info', 'control', 'No temp files to clear');
    }
    return { deleted, freedBytes };
  }

  // --- Full state for SSE ---

  getState(): ControlState {
    const snap = metrics.getSnapshot();
    const sessionUptime = (Date.now() - snap.serverStartedAt) / 1000;

    return {
      uptime: { session: sessionUptime, total: snap.totalUptime },
      disk: this.diskCache,
      clients: this.getClients(),
      recentFiles: this.getRecentFiles(),
      health: [], // async, fetched separately
      bandwidth: { ...this.bandwidth },
      scheduledScan: { ...this.scheduledScan },
      transcodes: this.getTranscodes(),
    };
  }

  destroy() {
    if (this.scanTimer) clearTimeout(this.scanTimer);
    if (this.diskPollTimer) clearInterval(this.diskPollTimer);
  }
}

export const controlService = new ControlService();
