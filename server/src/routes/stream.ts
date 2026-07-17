import { Router } from 'express';
import fs from 'fs';
import crypto from 'crypto';
import { spawn } from 'child_process';
import { config } from '../config.js';
import { libraryService } from '../services/libraryService.js';
import { metrics } from '../services/metricsService.js';
import { detectEncoder, type EncodeMode } from '../utils/encoderDetection.js';
import { HDR_STRIP_ARGS, AUDIO_AAC_STEREO_ARGS, STREAM_OUTPUT_ARGS } from '../utils/ffmpegConstants.js';
import { clampFloat, clampInt } from '../utils/validate.js';
import { probeVideoCodec, probeMediaInfo } from '../utils/ffprobe.js';

export const streamRouter = Router();

// Track logical streams per media item to avoid counting each range request as a separate stream.
// Key: mediaId, Value: { streamId, timeout }
const activeDirectStreams = new Map<string, { streamId: string; timeout: ReturnType<typeof setTimeout> }>();

/** Check if a file path is currently being streamed by any client. */
export function isFilePathBeingStreamed(filePath: string): boolean {
  for (const mediaId of activeDirectStreams.keys()) {
    const item = libraryService.getById(mediaId);
    if (item && item.filePath === filePath) return true;
  }
  return false;
}

const hwEncoder = detectEncoder();
metrics.log('info', 'stream', `Video encoder: ${hwEncoder}`);

/** Software libx264 encode args (no -ss — caller must prepend it). */
function buildSoftwareArgs(filePath: string): string[] {
  return [
    // Speed up input probing for large files
    '-probesize', '50000', '-analyzeduration', '0',
    '-i', filePath,
    '-c:v', 'libx264', '-preset', config.streaming.transcodePreset, '-tune', 'zerolatency', '-crf', config.streaming.transcodeCrf,
    '-pix_fmt', 'yuv420p',
    '-vf', `scale=-2:${config.streaming.maxResolution}`,
    // Strip HDR/BT.2020 color metadata so Safari doesn't reject the stream
    ...HDR_STRIP_ARGS,
  ];
}

streamRouter.get('/:id', (req, res) => {
  const item = libraryService.getById(req.params.id);
  if (!item) {
    return res.status(404).json({ error: 'Media not found' });
  }

  const filePath = item.filePath;
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found on disk' });
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  const mimeType = item.fileExtension === '.mp4' ? 'video/mp4' : 'video/x-matroska';
  const mediaId = req.params.id;
  const mediaName = item.title || item.fileName;

  // Reuse or create a logical stream ID for this media item.
  // Browsers send many range requests for a single video — we treat them as one stream.
  let existing = activeDirectStreams.get(mediaId);
  if (existing) {
    // Reset the inactivity timeout — stream is still alive
    clearTimeout(existing.timeout);
  } else {
    // New logical stream
    const streamId = crypto.randomUUID();
    existing = { streamId, timeout: setTimeout(() => {}, 0) };
    activeDirectStreams.set(mediaId, existing);
    metrics.startStream(streamId, mediaId, mediaName, 'direct');
  }
  const streamId = existing.streamId;

  // End the logical stream after inactivity timeout (viewer stopped/navigated away)
  existing.timeout = setTimeout(() => {
    activeDirectStreams.delete(mediaId);
    metrics.endStream(streamId, 'complete');
  }, config.streaming.timeoutMs);

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    let start = parseInt(parts[0], 10);
    if (!Number.isFinite(start) || start < 0) start = 0;
    if (start >= fileSize) start = fileSize - 1;
    let end = parts[1] ? parseInt(parts[1], 10) : Math.min(start + config.streaming.chunkSizeBytes, fileSize - 1);
    if (!Number.isFinite(end)) end = Math.min(start + config.streaming.chunkSizeBytes, fileSize - 1);
    if (end >= fileSize) end = fileSize - 1;
    if (end < start) end = start;
    const chunkSize = end - start + 1;

    const stream = fs.createReadStream(filePath, { start, end });
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': mimeType,
    });
    stream.on('data', (chunk) => metrics.recordBytes(streamId, chunk.length));
    stream.on('error', () => {
      activeDirectStreams.delete(mediaId);
      clearTimeout(existing!.timeout);
      metrics.endStream(streamId, 'error');
    });
    stream.pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': mimeType,
      'Accept-Ranges': 'bytes',
    });
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => metrics.recordBytes(streamId, chunk.length));
    stream.on('error', () => {
      activeDirectStreams.delete(mediaId);
      clearTimeout(existing!.timeout);
      metrics.endStream(streamId, 'error');
    });
    stream.pipe(res);
  }
});

// Remux/transcode MKV to fragmented MP4 for browser playback
streamRouter.get('/:id/transcode', async (req, res) => {
  // Safari sends Range probe requests for media. For live transcode streams
  // we can't support byte-range seeking, so respond with 200 + full stream.
  // Log the Range header so we can debug Safari behavior.
  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    metrics.log('info', 'stream', `Stream request with Range header: ${rangeHeader}`);
  }
  const item = libraryService.getById(req.params.id);
  if (!item) {
    return res.status(404).json({ error: 'Media not found' });
  }

  if (!fs.existsSync(item.filePath)) {
    return res.status(404).json({ error: 'File not found on disk' });
  }

  // Probe the video codec first to decide copy vs transcode
  const codec = await probeVideoCodec(item.filePath) || '';
  if (req.closed) return;

  const canCopyVideo = codec === 'h264' || codec === 'avc';
  const startTime = req.query.t !== undefined ? clampFloat(req.query.t, 0, 86400, 0) : 0;
  const audioTrack = req.query.audio !== undefined ? clampInt(req.query.audio, 0, 20, 0) : null;

  const args: string[] = [];

  if (startTime > 0) args.push('-ss', startTime.toString());

  if (canCopyVideo) {
    args.push('-i', item.filePath, '-c:v', 'copy');
  } else if (hwEncoder === 'nvenc') {
    args.push(
      '-hwaccel', 'cuda', '-hwaccel_output_format', 'cuda',
      '-i', item.filePath,
      '-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '28',
      '-vf', `scale_cuda=-2:min(${config.streaming.maxResolution}\\,ih)`,
    );
  } else if (hwEncoder === 'amf' && codec !== 'hevc' && codec !== 'h265') {
    // AMF works for non-HEVC inputs; HEVC/HDR crashes the AMF encoder
    args.push(
      '-i', item.filePath,
      '-c:v', 'h264_amf', '-quality', 'speed',
      '-vf', `format=nv12,scale=-2:'min(${config.streaming.maxResolution},ih)'`,
    );
  } else {
    args.push(...buildSoftwareArgs(item.filePath));
  }

  // Map specific audio track if requested, otherwise default
  if (audioTrack !== null && audioTrack >= 0) {
    args.push('-map', '0:v:0', '-map', `0:a:${audioTrack}`);
  }

  args.push(...AUDIO_AAC_STEREO_ARGS, ...STREAM_OUTPUT_ARGS);

  const mode = canCopyVideo ? 'remux' : (codec === 'hevc' || codec === 'h265' ? 'software' : hwEncoder);
  const streamId = crypto.randomUUID();
  const mediaName = item!.title || item!.fileName;

  let activeKillFn: (() => void) | null = null; // Track current FFmpeg kill function to avoid duplicate close handlers

  function launchFfmpeg(ffmpegArgs: string[], label: string, isFallback = false) {
    metrics.log('info', 'stream', `Transcoding: ${item!.fileName} (codec: ${codec}, mode: ${label}, start: ${startTime}s)`);
    metrics.log('info', 'stream', `FFmpeg args: ${ffmpegArgs.filter(a => a !== config.ffmpegPath && a !== item!.filePath).join(' ')}`);

    metrics.startStream(streamId, req.params.id, mediaName, label);

    const ffmpeg = spawn(config.ffmpegPath, ffmpegArgs, { windowsHide: true });
    if (ffmpeg.pid) metrics.registerFfmpeg(ffmpeg.pid);
    let bytesSent = 0;
    let killedByClient = false;

    if (!isFallback) {
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Accept-Ranges', 'none');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.flushHeaders();
    }

    ffmpeg.stdout.on('data', (chunk: Buffer) => { bytesSent += chunk.length; metrics.recordBytes(streamId, chunk.length); });
    // Don't auto-end res so fallback can still write to it
    ffmpeg.stdout.pipe(res, { end: false });

    let stderrLog = '';
    ffmpeg.stderr.on('data', (data: Buffer) => {
      stderrLog += data.toString();
    });

    ffmpeg.on('error', (err) => {
      metrics.log('error', 'stream', `FFmpeg spawn error: ${err?.message || err}`);
      if (!res.headersSent) {
        res.status(500).json({ error: 'FFmpeg failed to start' });
      }
    });

    ffmpeg.on('close', (code, signal) => {
      if (ffmpeg.pid) metrics.unregisterFfmpeg(ffmpeg.pid);
      if (killedByClient) {
        metrics.log('info', 'stream', `FFmpeg ${label} stopped — client disconnected (${bytesSent} bytes sent)`);
      } else if (code !== 0 && code !== 255) {
        metrics.log('error', 'stream', `FFmpeg ${label} exited with code ${code}, signal ${signal}, bytesSent ${bytesSent}. stderr: ${stderrLog.slice(-500)}`);
      }
      // If HW encoder crashed before sending any data, retry with software
      if (code !== 0 && code !== 255 && bytesSent === 0 && !res.writableEnded && label !== 'software') {
        metrics.endStream(streamId, `${label} failed, falling back`);
        metrics.log('warn', 'stream', `FFmpeg ${label} failed, falling back to software encoding`);
        const swArgs: string[] = [];
        if (startTime > 0) swArgs.push('-ss', startTime.toString());
        swArgs.push(...buildSoftwareArgs(item!.filePath));
        if (audioTrack !== null && audioTrack >= 0) {
          swArgs.push('-map', '0:v:0', '-map', `0:a:${audioTrack}`);
        }
        swArgs.push(...AUDIO_AAC_STEREO_ARGS, ...STREAM_OUTPUT_ARGS);
        launchFfmpeg(swArgs, 'software', true);
      } else {
        metrics.endStream(streamId, killedByClient ? 'client disconnect' : (code === 0 || code === 255 ? 'complete' : 'ffmpeg error'));
        // Final process done — end the response
        if (!res.writableEnded) res.end();
      }
    });

    // Update the kill function so the single close handler kills the current ffmpeg process
    activeKillFn = () => {
      killedByClient = true;
      metrics.log('info', 'stream', `Client disconnected, killing FFmpeg ${label} (bytesSent: ${bytesSent})`);
      ffmpeg.kill('SIGTERM');
    };
  }

  // Single close handler for the request — avoids duplicate handlers on fallback
  req.on('close', () => {
    if (activeKillFn) activeKillFn();
  });

  launchFfmpeg(args, mode);
});

// Get media duration and audio tracks via FFprobe
streamRouter.get('/:id/info', async (req, res) => {
  const item = libraryService.getById(req.params.id);
  if (!item) {
    return res.status(404).json({ error: 'Media not found' });
  }

  const info = await probeMediaInfo(item.filePath);
  if (!info) {
    return res.status(500).json({ error: 'Failed to probe media' });
  }
  res.json({ duration: info.duration, audioTracks: info.audioTracks });
});

// Endpoint to get VLC launch URL
streamRouter.get('/:id/vlc', (req, res) => {
  const item = libraryService.getById(req.params.id);
  if (!item) {
    return res.status(404).json({ error: 'Media not found' });
  }

  const filePath = item.filePath.replace(/\\/g, '/');
  const vlcUrl = `vlc://file:///${encodeURI(filePath)}`;
  res.json({ vlcUrl, filePath: item.filePath });
});
