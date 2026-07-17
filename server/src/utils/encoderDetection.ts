import { execFileSync } from 'child_process';
import { config } from '../config.js';

export type EncodeMode = 'nvenc' | 'amf' | 'software';

let cached: EncodeMode | null = null;

/** Probe GPU hardware encoders at startup: NVENC → AMF → software fallback. Result is cached — probes run once. */
export function detectEncoder(): EncodeMode {
  if (cached !== null) return cached;
  const ffmpeg = config.ffmpegPath;
  const testInput = ['-f', 'lavfi', '-i', 'color=c=black:s=256x256:d=0.5:r=24'];
  try {
    execFileSync(ffmpeg, [...testInput, '-c:v', 'h264_nvenc', '-f', 'null', '-'],
      { stdio: 'pipe', timeout: 10000 });
    cached = 'nvenc';
    return cached;
  } catch {}
  try {
    execFileSync(ffmpeg, [...testInput, '-c:v', 'h264_amf', '-f', 'null', '-'],
      { stdio: 'pipe', timeout: 10000 });
    cached = 'amf';
    return cached;
  } catch {}
  cached = 'software';
  return cached;
}
