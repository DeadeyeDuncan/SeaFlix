// Real-time server metrics & logging for the dashboard

import path from 'path';
import os from 'os';
import { exec, execFile } from 'child_process';
import { config } from '../config.js';
import { atomicWriteSync } from '../utils/atomicWrite.js';
import { loadVersioned, toVersionedJSON } from '../utils/versionedData.js';

/**
 * "Same viewing" window for play-count de-duplication. A single viewing of a
 * transcoded title re-hits the stream endpoint many times — every seek
 * re-requests /transcode?t=, buffering reconnects, and an encoder fallback
 * relaunches ffmpeg — and each used to bump the play count by 1 (which is how
 * one movie reached ~2000 "plays"). We only count a NEW play when the previous
 * access for that media was more than this long ago.
 */
export const PLAY_DEDUP_MS = 5 * 60 * 1000; // 5 minutes

/** True if this access should count as a fresh play (vs. continuation of one). */
export function shouldCountAsNewPlay(
  prevAccessedAt: number | null,
  now: number,
  windowMs: number = PLAY_DEDUP_MS,
): boolean {
  return prevAccessedAt === null || now - prevAccessedAt > windowMs;
}

export interface StreamInfo {
  id: string;
  mediaId: string;
  mediaName: string;
  mode: string;
  startedAt: number;
  bytesSent: number;
  lastChunkAt: number;
}

export interface LogEntry {
  timestamp: number;
  level: 'info' | 'warn' | 'error';
  category: string;
  message: string;
}

export interface SpeedSample {
  timestamp: number;
  bytesPerSec: number;
  activeStreams: number;
}

export interface SystemMetrics {
  cpuPercent: number;        // system-wide CPU usage 0-100
  gpuPercent: number;        // GPU utilization 0-100
  memUsedBytes: number;      // system memory used
  memTotalBytes: number;     // system memory total
  nodeRssBytes: number;      // Node.js resident set size
  nodeHeapUsed: number;      // Node.js heap used
  nodeHeapTotal: number;     // Node.js heap total
  nodeCpuPercent: number;    // Node.js CPU usage 0-100
  ffmpegCount: number;       // active FFmpeg processes
}

export interface AccessRecord {
  mediaId: string;
  mediaName: string;
  accessCount: number;
  totalBytesSent: number;
  lastAccessed: number;
}

type SSEClient = (data: string) => void;

const ACCESS_STATS_FILE = path.join(config.dataDir, 'access-stats.json');
const SERVER_STATS_FILE = path.join(config.dataDir, 'server-stats.json');
const ACCESS_STATS_VERSION = 2;
const SERVER_STATS_VERSION = 1;

interface PersistedStats {
  allTimeByteSent: number;
  totalUptime: number; // seconds of cumulative uptime across all sessions
  lastShutdown: number; // timestamp of last clean shutdown
}

class MetricsService {
  private activeStreams = new Map<string, StreamInfo>();
  private logs: LogEntry[] = [];
  private speedHistory: SpeedSample[] = [];
  private sessionBytesSent = 0;
  private sseClients = new Set<SSEClient>();
  private speedInterval: ReturnType<typeof setInterval> | null = null;
  private serverStartedAt = Date.now();

  // Persisted cumulative stats
  private allTimeBytesSent = 0;
  private totalPriorUptime = 0; // seconds of uptime from previous sessions

  // Track bytes in the last second for speed calculation
  private bytesInWindow = 0;
  private lastWindowReset = Date.now();

  // CPU tracking (delta-based)
  private prevCpuTimes = { idle: 0, total: 0 };
  private prevNodeCpu = process.cpuUsage();
  private prevNodeCpuTime = Date.now();
  private lastSystemMetrics: SystemMetrics | null = null;
  private ffmpegPids = new Set<number>();

  // GPU tracking
  private cachedGpuPercent = 0;
  private gpuPollInterval: ReturnType<typeof setInterval> | null = null;

  // File access tracking
  private accessStats = new Map<string, AccessRecord>();
  private accessSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private statsSaveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.loadAccessStats();
    this.loadServerStats();
    // Sample speed every second
    this.speedInterval = setInterval(() => this.sampleSpeed(), 1000);
    // Save server stats periodically (every 30s)
    setInterval(() => this.flushServerStats(), 30000);
    // Poll GPU utilization every 2 seconds (Windows only — uses performance counters)
    if (process.platform === 'win32') {
      this.pollGpu();
      this.gpuPollInterval = setInterval(() => this.pollGpu(), 2000);
    }
  }

  // --- Access stats persistence ---

  private loadAccessStats() {
    const data = loadVersioned<Record<string, AccessRecord>>({
      filePath: ACCESS_STATS_FILE,
      currentVersion: ACCESS_STATS_VERSION,
      defaultValue: {},
      // v1 was keyed by title and over-counted transcoded titles (one viewing
      // could log thousands of "plays"). v2 is keyed by mediaId with de-duped
      // counts — the old numbers are unrecoverable garbage, so reset them.
      migrations: { 1: () => ({}) },
    });
    for (const [key, val] of Object.entries(data)) {
      this.accessStats.set(key, val);
    }
  }

  private saveAccessStats() {
    if (this.accessSaveTimer) clearTimeout(this.accessSaveTimer);
    this.accessSaveTimer = setTimeout(() => {
      try {
        const obj: Record<string, AccessRecord> = Object.fromEntries(this.accessStats);
        atomicWriteSync(ACCESS_STATS_FILE, toVersionedJSON(obj, ACCESS_STATS_VERSION));
      } catch (err) {
        console.warn('Failed to save access stats:', err);
      }
    }, 2000);
  }

  flushAccessStats() {
    if (this.accessSaveTimer) clearTimeout(this.accessSaveTimer);
    try {
      const obj: Record<string, AccessRecord> = Object.fromEntries(this.accessStats);
      atomicWriteSync(ACCESS_STATS_FILE, toVersionedJSON(obj, ACCESS_STATS_VERSION));
    } catch (err) {
      console.warn('Failed to flush access stats:', err);
    }
  }

  // --- Server stats persistence ---

  private loadServerStats() {
    const data = loadVersioned<PersistedStats>({
      filePath: SERVER_STATS_FILE,
      currentVersion: SERVER_STATS_VERSION,
      defaultValue: { allTimeByteSent: 0, totalUptime: 0, lastShutdown: 0 },
    });
    this.allTimeBytesSent = data.allTimeByteSent || 0;
    this.totalPriorUptime = data.totalUptime || 0;
  }

  private saveServerStats() {
    if (this.statsSaveTimer) clearTimeout(this.statsSaveTimer);
    this.statsSaveTimer = setTimeout(() => this.flushServerStats(), 2000);
  }

  flushServerStats() {
    if (this.statsSaveTimer) clearTimeout(this.statsSaveTimer);
    try {
      const sessionUptime = (Date.now() - this.serverStartedAt) / 1000;
      const stats: PersistedStats = {
        allTimeByteSent: this.allTimeBytesSent + this.sessionBytesSent,
        totalUptime: this.totalPriorUptime + sessionUptime,
        lastShutdown: Date.now(),
      };
      atomicWriteSync(SERVER_STATS_FILE, toVersionedJSON(stats, SERVER_STATS_VERSION));
    } catch (err) {
      console.warn('Failed to flush server stats:', err);
    }
  }

  private recordAccess(mediaId: string, mediaName: string) {
    const now = Date.now();
    const existing = this.accessStats.get(mediaId);
    if (existing) {
      // Only count a NEW play if the previous access was outside the
      // same-viewing window — seeks, buffering reconnects, and encoder
      // fallbacks all re-hit this within a viewing and must not inflate it.
      if (shouldCountAsNewPlay(existing.lastAccessed, now)) existing.accessCount++;
      existing.lastAccessed = now;
      if (mediaName) existing.mediaName = mediaName; // keep display name fresh
    } else {
      this.accessStats.set(mediaId, {
        mediaId,
        mediaName,
        accessCount: 1,
        totalBytesSent: 0,
        lastAccessed: now,
      });
    }
    this.saveAccessStats();
    this.broadcast({ type: 'accessStats', stats: this.getAccessStatsArray() });
  }

  private recordAccessBytes(mediaId: string, bytes: number) {
    const existing = this.accessStats.get(mediaId);
    if (existing) {
      existing.totalBytesSent += bytes;
    }
  }

  private getAccessStatsArray(): AccessRecord[] {
    return Array.from(this.accessStats.values())
      .sort((a, b) => b.accessCount - a.accessCount);
  }

  // --- SSE ---

  addSSEClient(send: SSEClient) {
    this.sseClients.add(send);
    // Send initial state
    const sessionUptime = (Date.now() - this.serverStartedAt) / 1000;
    send(JSON.stringify({
      type: 'init',
      activeStreams: Array.from(this.activeStreams.values()),
      logs: this.logs.slice(-200),
      speedHistory: this.speedHistory.slice(-86400),
      totalBytesSent: this.allTimeBytesSent + this.sessionBytesSent,
      sessionBytesSent: this.sessionBytesSent,
      accessStats: this.getAccessStatsArray(),
      serverStartedAt: this.serverStartedAt,
      totalUptime: this.totalPriorUptime + sessionUptime,
      addresses: this.getAddresses(),
      system: this.lastSystemMetrics || this.sampleSystemMetrics(),
    }));
  }

  removeSSEClient(send: SSEClient) {
    this.sseClients.delete(send);
  }

  private broadcast(data: object) {
    const json = JSON.stringify(data);
    for (const send of this.sseClients) {
      try { send(json); } catch (e: any) { console.warn('SSE broadcast failed:', e?.message || 'unknown error'); }
    }
  }

  // --- Streams ---

  startStream(id: string, mediaId: string, mediaName: string, mode: string) {
    const info: StreamInfo = {
      id,
      mediaId,
      mediaName,
      mode,
      startedAt: Date.now(),
      bytesSent: 0,
      lastChunkAt: Date.now(),
    };
    this.activeStreams.set(id, info);
    this.recordAccess(mediaId, mediaName);
    this.log('info', 'stream', `Started streaming: ${mediaName} (${mode})`);
    this.broadcast({ type: 'streamStart', stream: info });
  }

  recordBytes(streamId: string, bytes: number) {
    const stream = this.activeStreams.get(streamId);
    if (stream) {
      stream.bytesSent += bytes;
      stream.lastChunkAt = Date.now();
      this.recordAccessBytes(stream.mediaId, bytes);
    }
    this.sessionBytesSent += bytes;
    this.bytesInWindow += bytes;
  }

  endStream(id: string, reason: string) {
    const stream = this.activeStreams.get(id);
    if (stream) {
      const duration = ((Date.now() - stream.startedAt) / 1000).toFixed(1);
      const mb = (stream.bytesSent / (1024 * 1024)).toFixed(1);
      this.log('info', 'stream', `Ended: ${stream.mediaName} — ${mb} MB in ${duration}s (${reason})`);
      this.activeStreams.delete(id);
      this.saveAccessStats();
      this.broadcast({ type: 'streamEnd', streamId: id, reason });
    }
  }

  // --- Logging ---

  log(level: LogEntry['level'], category: string, message: string) {
    const entry: LogEntry = { timestamp: Date.now(), level, category, message };
    this.logs.push(entry);
    // Keep last 500 entries in memory
    if (this.logs.length > 500) this.logs.splice(0, this.logs.length - 500);
    this.broadcast({ type: 'log', entry });
  }

  // --- Speed sampling ---

  private sampleSpeed() {
    const now = Date.now();
    const elapsed = (now - this.lastWindowReset) / 1000;
    const bytesPerSec = elapsed > 0 ? this.bytesInWindow / elapsed : 0;
    this.bytesInWindow = 0;
    this.lastWindowReset = now;

    const sample: SpeedSample = {
      timestamp: now,
      bytesPerSec,
      activeStreams: this.activeStreams.size,
    };
    this.speedHistory.push(sample);
    // Keep 5 minutes of history at 1s intervals
    // Keep 24 hours of history at 1s intervals
    if (this.speedHistory.length > 86400) this.speedHistory.splice(0, this.speedHistory.length - 86400);

    const systemMetrics = this.sampleSystemMetrics();

    this.broadcast({
      type: 'speed',
      sample,
      totalBytesSent: this.allTimeBytesSent + this.sessionBytesSent,
      sessionBytesSent: this.sessionBytesSent,
      activeStreams: Array.from(this.activeStreams.values()),
      system: systemMetrics,
    });
  }

  // --- FFmpeg process tracking ---

  registerFfmpeg(pid: number) {
    this.ffmpegPids.add(pid);
  }

  unregisterFfmpeg(pid: number) {
    this.ffmpegPids.delete(pid);
  }

  // --- GPU metrics (Windows) ---

  private pollGpu() {
    // Only measure GPU usage from active FFmpeg processes
    const pids = Array.from(this.ffmpegPids);
    if (pids.length === 0) {
      this.cachedGpuPercent = 0;
      return;
    }
    // GPU Engine counter instance names contain "pid_XXXX_" — filter to our FFmpeg PIDs
    // Use execFile to bypass shell (bash mangles PowerShell's $_ variables)
    const pidPattern = pids.map(p => `pid_${p}_`).join('|');
    const psScript = `try { $s = (Get-Counter '\\GPU Engine(*)\\Utilization Percentage' -ErrorAction Stop).CounterSamples | Where-Object { $_.InstanceName -match '${pidPattern}' }; if ($s) { [math]::Min(100, [math]::Round(($s | Measure-Object CookedValue -Sum).Sum)) } else { 0 } } catch { 0 }`;
    execFile('powershell', ['-NoProfile', '-NoLogo', '-Command', psScript],
      { timeout: 4000, windowsHide: true }, (err, stdout) => {
      if (err) {
        this.cachedGpuPercent = 0;
        return;
      }
      const val = parseInt(stdout.trim(), 10);
      this.cachedGpuPercent = isNaN(val) ? 0 : Math.min(100, Math.max(0, val));
    });
  }

  // --- System metrics ---

  private getCpuTimes() {
    const cpus = os.cpus();
    let idle = 0, total = 0;
    for (const cpu of cpus) {
      const t = cpu.times;
      idle += t.idle;
      total += t.user + t.nice + t.sys + t.irq + t.idle;
    }
    return { idle, total };
  }

  private sampleSystemMetrics(): SystemMetrics {
    // System CPU (delta)
    const cpuNow = this.getCpuTimes();
    const idleDelta = cpuNow.idle - this.prevCpuTimes.idle;
    const totalDelta = cpuNow.total - this.prevCpuTimes.total;
    const cpuPercent = totalDelta > 0 ? Math.round((1 - idleDelta / totalDelta) * 100) : 0;
    this.prevCpuTimes = cpuNow;

    // Node.js CPU (delta)
    const nodeNow = process.cpuUsage();
    const wallMs = Date.now() - this.prevNodeCpuTime;
    const userDelta = nodeNow.user - this.prevNodeCpu.user;
    const sysDelta = nodeNow.system - this.prevNodeCpu.system;
    // cpuUsage returns microseconds; wallMs is milliseconds
    const nodeCpuPercent = wallMs > 0
      ? Math.min(100, Math.round(((userDelta + sysDelta) / 1000) / wallMs * 100))
      : 0;
    this.prevNodeCpu = nodeNow;
    this.prevNodeCpuTime = Date.now();

    // Memory
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const mem = process.memoryUsage();

    this.lastSystemMetrics = {
      cpuPercent,
      gpuPercent: this.cachedGpuPercent,
      memUsedBytes: totalMem - freeMem,
      memTotalBytes: totalMem,
      nodeRssBytes: mem.rss,
      nodeHeapUsed: mem.heapUsed,
      nodeHeapTotal: mem.heapTotal,
      nodeCpuPercent,
      ffmpegCount: this.ffmpegPids.size,
    };

    return this.lastSystemMetrics;
  }

  // --- Server info ---

  private getAddresses(): string[] {
    const addrs: string[] = [`http://localhost:${config.port}`];
    const ifaces = os.networkInterfaces();
    for (const name of Object.keys(ifaces)) {
      for (const iface of ifaces[name] || []) {
        if (iface.family === 'IPv4' && !iface.internal) {
          addrs.push(`http://${iface.address}:${config.port}`);
        }
      }
    }
    return addrs;
  }

  // --- Getters ---

  getSnapshot() {
    const sessionUptime = (Date.now() - this.serverStartedAt) / 1000;
    return {
      activeStreams: Array.from(this.activeStreams.values()),
      logs: this.logs.slice(-200),
      speedHistory: this.speedHistory.slice(-86400),
      totalBytesSent: this.allTimeBytesSent + this.sessionBytesSent,
      sessionBytesSent: this.sessionBytesSent,
      accessStats: this.getAccessStatsArray(),
      serverStartedAt: this.serverStartedAt,
      totalUptime: this.totalPriorUptime + sessionUptime,
      addresses: this.getAddresses(),
      system: this.lastSystemMetrics || this.sampleSystemMetrics(),
    };
  }

  destroy() {
    if (this.speedInterval) clearInterval(this.speedInterval);
    if (this.gpuPollInterval) clearInterval(this.gpuPollInterval);
    this.flushAccessStats();
    this.flushServerStats();
  }
}

export const metrics = new MetricsService();
