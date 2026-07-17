// Library compression / optimization service
// Scans media files, identifies compression candidates, and re-encodes them

import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { config } from '../config.js';
import { metrics } from './metricsService.js';
import { atomicWriteSync } from '../utils/atomicWrite.js';
import { loadVersioned, toVersionedJSON } from '../utils/versionedData.js';
import { isFilePathBeingStreamed } from '../routes/stream.js';
import { detectEncoder } from '../utils/encoderDetection.js';
import { HDR_STRIP_ARGS, AUDIO_AAC_STEREO_ARGS } from '../utils/ffmpegConstants.js';
import { probeVideo } from '../utils/ffprobe.js';

const hwEncoder = detectEncoder();

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface FileAnalysis {
  filePath: string;
  fileName: string;
  parentFolder: string;       // e.g. "Movies" or "TV Shows/Game of Thrones/Season 1"
  codec: string;              // h264, hevc, etc.
  width: number;
  height: number;
  bitrateBps: number;
  durationSec: number;
  fileSizeBytes: number;
  pixFmt: string;
  estimatedNewSize: number;   // bytes
  estimatedSavings: number;   // bytes
  savingsPercent: number;
  reason: string;             // why we recommend compression
}

export interface CompressionJob {
  id: string;
  file: FileAnalysis;
  status: 'queued' | 'encoding' | 'verifying' | 'replacing' | 'done' | 'failed' | 'cancelled';
  progress: number;           // 0-100
  speed: string;              // e.g. "3.2x"
  fps: number;
  currentSize: number;        // bytes written so far
  startedAt: number;
  retryCount?: number;
  error?: string;
  outputPath?: string;
}

export interface CompressionState {
  scanning: boolean;
  scanProgress: number;       // 0-100
  candidates: FileAnalysis[];
  totalOriginalSize: number;
  totalEstimatedSavings: number;
  queue: CompressionJob[];
  activeJob: CompressionJob | null;
  completed: CompressionJob[];
  totalReclaimed: number;     // actual bytes saved from completed jobs
  scanTotal: number;
  scanAnalyzed: number;
  scanRejected: {
    tooShort: number;
    alreadyOptimal: number;
    savingsTooSmall: number;
  } | null;
}

type StateListener = (state: CompressionState) => void;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Limits concurrent async tasks to `limit` at a time. */
function createSemaphore(limit: number) {
  let active = 0;
  const queue: Array<() => void> = [];

  function release() {
    active--;
    if (queue.length > 0) { active++; queue.shift()!(); }
  }

  return function acquire<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      function run() {
        fn().then(
          (v) => { resolve(v); release(); },
          (e) => { reject(e); release(); },
        );
      }
      if (active < limit) { active++; run(); } else { queue.push(run); }
    });
  };
}


/** Target bitrate for H.264 at a given resolution (bits/sec) — reasonable quality */
function targetBitrate(width: number, height: number, isAnimation: boolean): number {
  const pixels = width * height;
  const factor = isAnimation ? 0.6 : 1.0;
  // Rough CRF-equivalent target bitrates
  if (pixels >= 3840 * 2160) return Math.round(12_000_000 * factor);  // 4K → target 1080p output
  if (pixels >= 1920 * 1080) return Math.round(4_500_000 * factor);
  if (pixels >= 1280 * 720)  return Math.round(2_500_000 * factor);
  if (pixels >= 720 * 480)   return Math.round(1_200_000 * factor);
  return Math.round(800_000 * factor);
}

/** Estimate output size in bytes */
function estimateSize(durationSec: number, targetBps: number): number {
  // Add ~15% for audio overhead + container
  return Math.round((targetBps * durationSec / 8) * 1.15);
}

/** Returns available bytes on the filesystem containing filePath, or null on error. */
function getAvailableBytes(filePath: string): Promise<number | null> {
  return new Promise((resolve) => {
    fs.statfs(path.dirname(filePath), (err: NodeJS.ErrnoException | null, stats: fs.StatsFs) => {
      if (err) { resolve(null); return; }
      resolve(stats.bavail * stats.bsize);
    });
  });
}

// Encode timeout pulled from config (env config.compression.timeoutMs, default 7200000 ms = 120 min)

// Animation folder name hints
const ANIMATION_HINTS = /futurama|anime|ghibli|cartoon|animated|simpsons|rick.and.morty|bob.+burger|family.guy|south.park|avatar/i;

function isLikelyAnimation(filePath: string): boolean {
  return ANIMATION_HINTS.test(filePath);
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

const COMPRESSION_STATS_FILE = path.join(config.dataDir, 'compression-stats.json');
const COMPRESSION_STATS_VERSION = 1;

interface PersistedCompressionStats {
  totalReclaimed: number;
  completedFiles: { name: string; saved: number; date: number }[];
}

const COMPRESSION_STATS_DEFAULT: PersistedCompressionStats = { totalReclaimed: 0, completedFiles: [] };

function loadPersistedStats(): PersistedCompressionStats {
  return loadVersioned<PersistedCompressionStats>({
    filePath: COMPRESSION_STATS_FILE,
    currentVersion: COMPRESSION_STATS_VERSION,
    defaultValue: { ...COMPRESSION_STATS_DEFAULT },
  });
}

function savePersistedStats(stats: PersistedCompressionStats) {
  try {
    atomicWriteSync(COMPRESSION_STATS_FILE, toVersionedJSON(stats, COMPRESSION_STATS_VERSION));
  } catch (err) {
    metrics.log('warn', 'compression', `Failed to save compression stats: ${err}`);
  }
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

class CompressionService {
  private state: CompressionState = {
    scanning: false,
    scanProgress: 0,
    candidates: [],
    totalOriginalSize: 0,
    totalEstimatedSavings: 0,
    queue: [],
    activeJob: null,
    completed: [],
    totalReclaimed: 0,
    scanTotal: 0,
    scanAnalyzed: 0,
    scanRejected: null,
  };

  private listeners = new Set<StateListener>();
  private scanAbort = false;
  private encodeProcess: ReturnType<typeof spawn> | null = null;
  private jobAbort = false;
  private persisted: PersistedCompressionStats;
  private gpuBlacklist = new Set<string>();  // files that failed GPU encode → retry with software

  constructor() {
    this.persisted = loadPersistedStats();
    this.state.totalReclaimed = this.persisted.totalReclaimed;
  }

  // --- Listener management (for SSE) ---

  addListener(fn: StateListener) { this.listeners.add(fn); }
  removeListener(fn: StateListener) { this.listeners.delete(fn); }

  private notify() {
    for (const fn of this.listeners) {
      try { fn(this.state); } catch (e: any) { metrics.log('warn', 'compression', e?.message || 'listener notification failed'); }
    }
  }

  getState(): CompressionState {
    return this.state;
  }

  // --- Scan ---

  async scan() {
    if (this.state.scanning) return;
    this.state.scanning = true;
    this.state.scanProgress = 0;
    this.state.candidates = [];
    this.state.scanTotal = 0;
    this.state.scanAnalyzed = 0;
    this.state.scanRejected = { tooShort: 0, alreadyOptimal: 0, savingsTooSmall: 0 };
    this.scanAbort = false;
    this.notify();

    metrics.log('info', 'compress', 'Scanning library for compression candidates...');

    const mediaFolders = ['Movies', 'TV Shows'];
    const allFiles: string[] = [];

    for (const folder of mediaFolders) {
      const root = path.join(config.mediaRoot, folder);
      if (!fs.existsSync(root)) continue;
      await this.collectVideoFiles(root, allFiles);
    }

    metrics.log('info', 'compress', `Found ${allFiles.length} video files to analyze`);

    this.state.scanTotal = allFiles.length;
    this.notify();

    const candidates: FileAnalysis[] = [];
    let totalOriginal = 0;
    let totalSavings = 0;

    const sem = createSemaphore(config.compression.scanConcurrency);

    const tasks = allFiles.map((filePath) =>
      sem(async () => {
        if (this.scanAbort) return;

        const probe = await probeVideo(filePath);

        this.state.scanAnalyzed++;
        this.state.scanProgress = Math.round((this.state.scanAnalyzed / allFiles.length) * 100);
        // Notify every 5 files or on last file to avoid flooding
        if (this.state.scanAnalyzed % 5 === 0 || this.state.scanAnalyzed === allFiles.length) this.notify();

        if (!probe || probe.duration < 30) {
          this.state.scanRejected!.tooShort++;
          return;
        }

        const fileSize = fs.statSync(filePath).size;
        const relativePath = path.relative(config.mediaRoot, filePath);
        const parentFolder = path.dirname(relativePath);
        const animation = isLikelyAnimation(filePath);

        // Determine if this file is a compression candidate
        const reasons: string[] = [];
        let outputHeight = Math.min(probe.height, 1080);
        let outputWidth = Math.round(outputHeight * (probe.width / probe.height));
        // Ensure even dimensions
        outputWidth = outputWidth % 2 === 0 ? outputWidth : outputWidth + 1;

        // 4K content — will be downscaled to 1080p
        if (probe.height > 1080) {
          reasons.push(`${probe.width}x${probe.height} → 1080p`);
        }

        // Non-H.264 codec — requires real-time transcoding for playback
        if (probe.codec !== 'h264') {
          reasons.push(`${probe.codec.toUpperCase()} → H.264 (enables direct streaming)`);
        }

        // High bitrate for resolution
        const target = targetBitrate(outputWidth, outputHeight, animation);
        if (probe.bitrate > target * 2.5) {
          const currentMbps = (probe.bitrate / 1_000_000).toFixed(1);
          const targetMbps = (target / 1_000_000).toFixed(1);
          reasons.push(`${currentMbps} Mbps → ~${targetMbps} Mbps`);
        }

        if (reasons.length === 0) {
          this.state.scanRejected!.alreadyOptimal++;
          return;
        }

        const estimatedNew = estimateSize(probe.duration, target);
        const savings = fileSize - estimatedNew;

        // Only recommend if we'd save at least 20% and 100MB
        if (savings < 100_000_000 || savings / fileSize < 0.2) {
          this.state.scanRejected!.savingsTooSmall++;
          return;
        }

        candidates.push({
          filePath,
          fileName: path.basename(filePath),
          parentFolder,
          codec: probe.codec,
          width: probe.width,
          height: probe.height,
          bitrateBps: probe.bitrate,
          durationSec: probe.duration,
          fileSizeBytes: fileSize,
          pixFmt: probe.pixFmt,
          estimatedNewSize: estimatedNew,
          estimatedSavings: savings,
          savingsPercent: Math.round((savings / fileSize) * 100),
          reason: reasons.join('; '),
        });

        totalOriginal += fileSize;
        totalSavings += savings;
      })
    );

    await Promise.allSettled(tasks);

    // Sort by savings descending
    candidates.sort((a, b) => b.estimatedSavings - a.estimatedSavings);

    this.state.candidates = candidates;
    this.state.totalOriginalSize = totalOriginal;
    this.state.totalEstimatedSavings = totalSavings;
    this.state.scanning = false;
    this.state.scanProgress = 100;
    this.notify();

    metrics.log('info', 'compress',
      `Scan complete: ${candidates.length} candidates, ~${(totalSavings / 1073741824).toFixed(1)} GB potential savings`);
  }

  cancelScan() {
    this.scanAbort = true;
  }

  private async collectVideoFiles(dir: string, out: string[]) {
    const exts = new Set(['.mkv', '.mp4', '.avi', '.m4v', '.wmv', '.mov']);
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (this.scanAbort) return;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await this.collectVideoFiles(fullPath, out);
        } else if (exts.has(path.extname(entry.name).toLowerCase())) {
          out.push(fullPath);
        }
      }
    } catch (e: any) { metrics.log('warn', 'compression', e?.message || 'failed to read directory'); }
  }

  // --- Queue management ---

  enqueue(filePaths: string[]) {
    for (const fp of filePaths) {
      const candidate = this.state.candidates.find(c => c.filePath === fp);
      if (!candidate) continue;
      // Don't re-add if already queued or active
      if (this.state.queue.find(j => j.file.filePath === fp)) continue;
      if (this.state.activeJob?.file.filePath === fp) continue;

      const job: CompressionJob = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        file: candidate,
        status: 'queued',
        progress: 0,
        speed: '',
        fps: 0,
        currentSize: 0,
        startedAt: 0,
      };
      this.state.queue.push(job);
    }
    this.notify();
    this.processNext();
  }

  enqueueAll() {
    this.enqueue(this.state.candidates.map(c => c.filePath));
  }

  cancelJob(jobId: string) {
    // Remove from queue
    const queueIdx = this.state.queue.findIndex(j => j.id === jobId);
    if (queueIdx >= 0) {
      this.state.queue.splice(queueIdx, 1);
      this.notify();
      return;
    }
    // Cancel active job
    if (this.state.activeJob?.id === jobId) {
      this.jobAbort = true;
      if (this.encodeProcess) {
        try { this.encodeProcess.kill('SIGTERM'); } catch {}
      }
    }
  }

  cancelAll() {
    this.state.queue = [];
    this.jobAbort = true;
    if (this.encodeProcess) {
      try { this.encodeProcess.kill('SIGTERM'); } catch {}
    }
    this.notify();
  }

  retryJob(jobId: string): boolean {
    const idx = this.state.completed.findIndex(j => j.id === jobId);
    if (idx < 0) return false;
    const job = this.state.completed[idx];
    if (job.status !== 'failed') return false;

    this.state.completed.splice(idx, 1);
    // Clear GPU blacklist so GPU encode is re-attempted first
    this.gpuBlacklist.delete(job.file.filePath);

    job.status = 'queued';
    job.progress = 0;
    job.speed = '';
    job.fps = 0;
    job.currentSize = 0;
    job.startedAt = 0;
    job.error = undefined;
    job.retryCount = (job.retryCount || 0) + 1;
    job.outputPath = undefined;

    this.state.queue.push(job);
    this.notify();
    this.processNext();
    return true;
  }

  getGpuBlacklist(): string[] {
    return Array.from(this.gpuBlacklist);
  }

  clearGpuBlacklist(): void {
    this.gpuBlacklist.clear();
    this.notify();
  }

  // --- Encode ---

  private async processNext() {
    if (this.state.activeJob) return;
    if (this.state.queue.length === 0) return;

    const job = this.state.queue.shift()!;
    job.status = 'encoding';
    job.startedAt = Date.now();
    this.state.activeJob = job;
    this.jobAbort = false;
    this.notify();

    const wouldUseGpu = hwEncoder !== 'software' && !this.gpuBlacklist.has(job.file.filePath);
    const encoder = wouldUseGpu ? hwEncoder : 'software';
    metrics.log('info', 'compress', `Encoding: ${job.file.fileName} [${encoder}]`);

    // Disk space pre-check: need ~1.5× input size (original + temp + bak may coexist)
    const requiredBytes = Math.round(job.file.fileSizeBytes * 1.5);
    const availableBytes = await getAvailableBytes(job.file.filePath);
    if (availableBytes !== null && availableBytes < requiredBytes) {
      const requiredGB = (requiredBytes / 1_073_741_824).toFixed(1);
      const availableGB = (availableBytes / 1_073_741_824).toFixed(1);
      job.status = 'failed';
      job.error = `Insufficient disk space: need ~${requiredGB} GB, only ${availableGB} GB available`;
      metrics.log('error', 'compress', `Disk space check failed for ${job.file.fileName}: ${job.error}`);
      this.state.completed.push(job);
      if (this.state.completed.length > 50) this.state.completed.shift();
      this.state.activeJob = null;
      this.notify();
      this.processNext();
      return;
    }

    try {
      await this.runEncode(job, !wouldUseGpu);

      if (this.jobAbort) {
        job.status = 'cancelled';
        metrics.log('warn', 'compress', `Cancelled: ${job.file.fileName}`);
        // Clean up partial output
        if (job.outputPath && fs.existsSync(job.outputPath)) {
          try { fs.unlinkSync(job.outputPath); } catch (e: any) { metrics.log('warn', 'compression', e?.message || 'failed to clean up partial output'); }
        }
      } else {
        // Verify output exists and is reasonable
        job.status = 'verifying';
        this.notify();

        const outputSize = fs.statSync(job.outputPath!).size;
        if (outputSize < 1000) {
          throw new Error('Output file too small — encode likely failed');
        }

        // Check if the file is currently being streamed — wait and retry if so
        const originalPath = job.file.filePath;
        if (isFilePathBeingStreamed(originalPath)) {
          metrics.log('warn', 'compress', `Delaying replace for ${job.file.fileName} — file is being streamed`);
          // Wait 35s (stream timeout is 30s) and check again
          await new Promise(resolve => setTimeout(resolve, 35000));
          if (isFilePathBeingStreamed(originalPath)) {
            throw new Error('File still being streamed after waiting — skipping replacement');
          }
        }

        // Replace original
        job.status = 'replacing';
        this.notify();
        const backupPath = originalPath + '.bak';

        // Rename original to .bak, move new file in
        fs.renameSync(originalPath, backupPath);

        // If output is .mp4 and original was .mkv, we keep the .mp4 extension
        const ext = path.extname(originalPath);
        const newExt = '.mp4';
        let finalPath = originalPath;
        if (ext.toLowerCase() !== newExt) {
          finalPath = originalPath.replace(/\.[^.]+$/, newExt);
        }

        fs.renameSync(job.outputPath!, finalPath);

        // Delete the backup
        try { fs.unlinkSync(backupPath); } catch (e: any) { metrics.log('warn', 'compression', e?.message || 'failed to delete backup file'); }

        const saved = job.file.fileSizeBytes - outputSize;
        job.status = 'done';
        job.progress = 100;
        job.currentSize = outputSize;

        this.state.totalReclaimed += saved;
        this.persisted.totalReclaimed = this.state.totalReclaimed;
        this.persisted.completedFiles.push({
          name: job.file.fileName,
          saved,
          date: Date.now(),
        });
        // Keep last 100 entries
        if (this.persisted.completedFiles.length > 100) {
          this.persisted.completedFiles = this.persisted.completedFiles.slice(-100);
        }
        savePersistedStats(this.persisted);

        metrics.log('info', 'compress',
          `Done: ${job.file.fileName} — saved ${(saved / 1073741824).toFixed(2)} GB`);
      }
    } catch (err: any) {
      // Clean up partial output
      if (job.outputPath && fs.existsSync(job.outputPath)) {
        try { fs.unlinkSync(job.outputPath); } catch (e: any) { metrics.log('warn', 'compression', e?.message || 'failed to clean up partial output'); }
      }

      // If GPU encode failed, retry automatically with software
      if (wouldUseGpu && !this.jobAbort) {
        this.gpuBlacklist.add(job.file.filePath);
        metrics.log('warn', 'compress',
          `GPU encode failed for ${job.file.fileName}, retrying with software — ${err.message || err}`);
        job.status = 'encoding';
        job.progress = 0;
        job.speed = '';
        job.fps = 0;
        job.currentSize = 0;
        job.startedAt = Date.now();
        this.notify();

        try {
          await this.runEncode(job, true);

          if (!this.jobAbort) {
            job.status = 'verifying';
            this.notify();
            const outputSize = fs.statSync(job.outputPath!).size;
            if (outputSize < 1000) throw new Error('Output file too small');

            job.status = 'replacing';
            this.notify();
            const originalPath = job.file.filePath;
            const backupPath = originalPath + '.bak';
            fs.renameSync(originalPath, backupPath);
            const newExt = '.mp4';
            let finalPath = originalPath;
            if (path.extname(originalPath).toLowerCase() !== newExt) {
              finalPath = originalPath.replace(/\.[^.]+$/, newExt);
            }
            fs.renameSync(job.outputPath!, finalPath);
            try { fs.unlinkSync(backupPath); } catch (e: any) { metrics.log('warn', 'compression', e?.message || 'failed to delete backup file'); }

            const saved = job.file.fileSizeBytes - outputSize;
            job.status = 'done';
            job.progress = 100;
            job.currentSize = outputSize;
            this.state.totalReclaimed += saved;
            this.persisted.totalReclaimed = this.state.totalReclaimed;
            this.persisted.completedFiles.push({ name: job.file.fileName, saved, date: Date.now() });
            if (this.persisted.completedFiles.length > 100) {
              this.persisted.completedFiles = this.persisted.completedFiles.slice(-100);
            }
            savePersistedStats(this.persisted);
            metrics.log('info', 'compress',
              `Done (software fallback): ${job.file.fileName} — saved ${(saved / 1073741824).toFixed(2)} GB`);
          }
        } catch (retryErr: any) {
          job.status = 'failed';
          job.error = retryErr.message || String(retryErr);
          metrics.log('error', 'compress', `Failed (software fallback): ${job.file.fileName} — ${job.error}`);
          if (job.outputPath && fs.existsSync(job.outputPath)) {
            try { fs.unlinkSync(job.outputPath); } catch (e: any) { metrics.log('warn', 'compression', e?.message || 'failed to clean up partial output'); }
          }
        }
      } else {
        job.status = 'failed';
        job.error = err.message || String(err);
        metrics.log('error', 'compress', `Failed: ${job.file.fileName} — ${job.error}`);
      }
    }

    this.state.completed.push(job);
    // Keep last 50 completed
    if (this.state.completed.length > 50) this.state.completed.shift();
    this.state.activeJob = null;
    this.notify();

    // Process next in queue
    this.processNext();
  }

  private runEncode(job: CompressionJob, forceSoftware = false): Promise<void> {
    return new Promise((resolve, reject) => {
      const input = job.file.filePath;
      const dir = path.dirname(input);
      const baseName = path.basename(input, path.extname(input));
      const outputPath = path.join(dir, baseName + '.seaflix-temp.mp4');
      job.outputPath = outputPath;

      // Build ffmpeg args
      const targetHeight = Math.min(job.file.height, 1080);
      const needsScale = job.file.height > 1080;
      const animation = isLikelyAnimation(input);
      const useGpu = !forceSoftware && hwEncoder !== 'software';

      const outputWidth = Math.round(targetHeight * (job.file.width / job.file.height));
      const target = targetBitrate(
        needsScale ? (outputWidth % 2 === 0 ? outputWidth : outputWidth + 1) : job.file.width,
        needsScale ? targetHeight : job.file.height,
        animation,
      );

      const args: string[] = [
        '-y',
        '-i', input,
        '-map', '0:v:0', '-map', '0:a:0?',
      ];

      if (useGpu) {
        // GPU encoding: use target bitrate (AMF/NVENC don't support true CRF)
        const encoderName = hwEncoder === 'amf' ? 'h264_amf' : 'h264_nvenc';
        args.push(
          '-c:v', encoderName,
          '-b:v', String(target),
          '-maxrate', String(Math.round(target * 1.5)),
          '-bufsize', String(Math.round(target * 3)),
          '-pix_fmt', 'yuv420p',
        );
        if (hwEncoder === 'amf') {
          args.push('-quality', 'balanced');
        } else {
          args.push('-preset', 'p4', '-tune', 'hq');
        }
      } else {
        // CPU fallback: CRF mode for best quality-per-byte
        const crf = animation ? '24' : '21';
        args.push(
          '-c:v', 'libx264',
          '-preset', 'medium',
          '-crf', crf,
          '-pix_fmt', 'yuv420p',
        );
      }

      if (needsScale) {
        args.push('-vf', `scale=-2:${targetHeight}`);
      }

      // Strip HDR metadata for compatibility
      args.push(...HDR_STRIP_ARGS);

      // Audio: AAC stereo
      args.push(...AUDIO_AAC_STEREO_ARGS);

      // MP4 output
      args.push(
        '-movflags', '+faststart',
        '-progress', 'pipe:1',
        outputPath,
      );

      const proc = spawn(config.ffmpegPath, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      this.encodeProcess = proc;
      if (proc.pid) metrics.registerFfmpeg(proc.pid);

      // Timeout watchdog — kills ffmpeg if it stalls
      let timeoutHandle: ReturnType<typeof setTimeout> | null = setTimeout(() => {
        timeoutHandle = null;
        try { proc.kill('SIGTERM'); } catch {}
        // SIGTERM may be ignored on Windows; escalate after 5s
        setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} }, 5000);
        (proc as any).__timedOut = true;
      }, config.compression.timeoutMs);

      // Parse progress from stdout
      let progressBuf = '';
      proc.stdout!.on('data', (chunk: Buffer) => {
        progressBuf += chunk.toString();
        const lines = progressBuf.split('\n');
        progressBuf = lines.pop() || '';

        let outTimeUs = 0;
        let speed = '';
        let fps = 0;
        let totalSize = 0;

        for (const line of lines) {
          const [key, val] = line.split('=').map(s => s.trim());
          if (key === 'out_time_us') outTimeUs = parseInt(val, 10) || 0;
          if (key === 'speed') speed = val;
          if (key === 'fps') fps = parseFloat(val) || 0;
          if (key === 'total_size') totalSize = parseInt(val, 10) || 0;
        }

        if (outTimeUs > 0 && job.file.durationSec > 0) {
          const progressSec = outTimeUs / 1_000_000;
          job.progress = Math.min(99, Math.round((progressSec / job.file.durationSec) * 100));
          job.speed = speed;
          job.fps = fps;
          job.currentSize = totalSize;
          this.notify();
        }
      });

      let stderrBuf = '';
      proc.stderr!.on('data', (chunk: Buffer) => {
        stderrBuf += chunk.toString();
        // Keep only last 2KB of stderr
        if (stderrBuf.length > 2048) stderrBuf = stderrBuf.slice(-2048);
      });

      proc.on('close', (code) => {
        if (timeoutHandle) { clearTimeout(timeoutHandle); timeoutHandle = null; }
        if (proc.pid) metrics.unregisterFfmpeg(proc.pid);
        this.encodeProcess = null;
        if (this.jobAbort) {
          resolve();
        } else if ((proc as any).__timedOut) {
          reject(new Error(`Encode timed out after ${config.compression.timeoutMs / 60000} minutes`));
        } else if (code === 0) {
          resolve();
        } else {
          // Extract useful error from stderr
          const lastLines = stderrBuf.split('\n').filter(l => l.trim()).slice(-3).join(' ');
          reject(new Error(`FFmpeg exited with code ${code}: ${lastLines}`));
        }
      });

      proc.on('error', (err) => {
        if (proc.pid) metrics.unregisterFfmpeg(proc.pid);
        this.encodeProcess = null;
        reject(err);
      });
    });
  }

  // --- Cleanup ---

  destroy() {
    this.cancelAll();
    this.scanAbort = true;
  }
}

export const compressionService = new CompressionService();
