// Shared ffprobe utility — centralises all ffprobe invocations

import { execFile } from 'child_process';
import path from 'path';
import { config } from '../config.js';
import { metrics } from '../services/metricsService.js';

// Derive ffprobe path from ffmpeg path (same directory)
const ffprobePath = (() => {
  const dir = path.dirname(config.ffmpegPath);
  if (dir === '.') return 'ffprobe';
  const ext = process.platform === 'win32' ? '.exe' : '';
  return path.join(dir, 'ffprobe' + ext);
})();

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface VideoProbe {
  codec: string;
  width: number;
  height: number;
  bitrate: number;
  duration: number;
  pixFmt: string;
}

export interface AudioTrack {
  index: number;
  language: string;
  title: string;
  codec: string;
  channels: number;
  channelLayout: string;
}

export interface MediaInfo {
  duration: number;
  audioTracks: AudioTrack[];
}

export interface SubtitleStream {
  index: number;
  codec: string;
  language: string;
  title: string;
}

// ---------------------------------------------------------------------------
// probeVideo — replaces compressionService's probeFile()
// ---------------------------------------------------------------------------

export function probeVideo(
  filePath: string,
  timeoutMs = config.compression.ffprobeTimeoutMs,
): Promise<VideoProbe | null> {
  return new Promise((resolve) => {
    execFile(ffprobePath, [
      '-v', 'quiet',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name,width,height,pix_fmt',
      '-show_entries', 'format=duration,bit_rate',
      '-of', 'json',
      filePath,
    ], { timeout: timeoutMs, windowsHide: true }, (err, stdout) => {
      if (err) { resolve(null); return; }
      try {
        const data = JSON.parse(stdout);
        const stream = data.streams?.[0];
        const format = data.format;
        if (!stream) { resolve(null); return; }
        resolve({
          codec: (stream.codec_name || '').toLowerCase(),
          width: stream.width || 0,
          height: stream.height || 0,
          pixFmt: stream.pix_fmt || 'yuv420p',
          bitrate: parseInt(format?.bit_rate || '0', 10),
          duration: parseFloat(format?.duration || '0'),
        });
      } catch (e: any) {
        metrics.log('warn', 'ffprobe', e?.message || 'ffprobe JSON parse failed');
        resolve(null);
      }
    });
  });
}

// ---------------------------------------------------------------------------
// probeVideoCodec — replaces stream.ts inline codec check
// ---------------------------------------------------------------------------

export function probeVideoCodec(
  filePath: string,
  timeoutMs = 10000,
): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(ffprobePath, [
      '-v', 'quiet',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name',
      '-of', 'csv=p=0',
      filePath,
    ], { timeout: timeoutMs, windowsHide: true }, (err, stdout) => {
      if (err) {
        metrics.log('warn', 'ffprobe', `probeVideoCodec failed: ${err.message}`);
        resolve(null);
        return;
      }
      const codec = (stdout || '').trim().toLowerCase();
      resolve(codec || null);
    });
  });
}

// ---------------------------------------------------------------------------
// probeMediaInfo — replaces stream.ts inline media info probe
// ---------------------------------------------------------------------------

export function probeMediaInfo(
  filePath: string,
  timeoutMs = 10000,
): Promise<MediaInfo | null> {
  return new Promise((resolve) => {
    execFile(ffprobePath, [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      '-select_streams', 'a',
      filePath,
    ], { timeout: timeoutMs, windowsHide: true }, (err, stdout) => {
      if (err) {
        metrics.log('warn', 'ffprobe', `probeMediaInfo failed: ${err.message}`);
        resolve(null);
        return;
      }
      try {
        const data = JSON.parse(stdout);
        const duration = parseFloat(data.format?.duration || '0');
        const audioTracks: AudioTrack[] = (data.streams || []).map((s: any, i: number) => ({
          index: i,
          language: s.tags?.language || 'und',
          title: s.tags?.title || '',
          codec: s.codec_name || '',
          channels: s.channels || 0,
          channelLayout: s.channel_layout || '',
        }));
        resolve({ duration, audioTracks });
      } catch (e: any) {
        metrics.log('warn', 'ffprobe', e?.message || 'probeMediaInfo JSON parse failed');
        resolve(null);
      }
    });
  });
}

// ---------------------------------------------------------------------------
// probeSubtitles — replaces subtitleProber's probeSubtitleStreams()
// ---------------------------------------------------------------------------

export function probeSubtitles(
  filePath: string,
  timeoutMs = 10000,
): Promise<SubtitleStream[]> {
  return new Promise((resolve) => {
    execFile(ffprobePath, [
      '-v', 'quiet',
      '-select_streams', 's',
      '-show_entries', 'stream=index,codec_name,codec_type:stream_tags=language,title',
      '-of', 'json',
      filePath,
    ], { timeout: timeoutMs, windowsHide: true }, (err, stdout) => {
      if (err) { resolve([]); return; }
      try {
        const data = JSON.parse(stdout);
        const streams: SubtitleStream[] = ((data.streams || []) as any[])
          .filter((s: any) => s.codec_type === 'subtitle')
          .map((s: any) => ({
            index: s.index,
            codec: s.codec_name || '',
            language: s.tags?.language || '',
            title: s.tags?.title || '',
          }));
        resolve(streams);
      } catch (parseErr: any) {
        metrics.log('warn', 'ffprobe', `probeSubtitles parse failed: ${parseErr?.message || parseErr}`);
        resolve([]);
      }
    });
  });
}
