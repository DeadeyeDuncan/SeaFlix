import fs from 'fs';
import path from 'path';
import { ScannedFile } from '../types/library.js';
import { metrics } from '../services/metricsService.js';

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mkv']);
const IGNORED_FOLDERS = new Set(['unsorted', 'node_modules', '.git', 'subs', 'featurettes', 'extras', 'bonus']);

export function walkMediaFiles(mediaRoot: string): { videos: ScannedFile[]; subtitles: Map<string, string[]> } {
  const videos: ScannedFile[] = [];
  const subtitles = new Map<string, string[]>(); // episodeBaseName -> srt file paths

  function walk(dir: string, depth: number = 0) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      metrics.log('warn', 'scanner', `Cannot read directory, skipping: ${dir}`);
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name).replace(/\\/g, '/');

      if (entry.isDirectory()) {
        const lowerName = entry.name.toLowerCase();
        // Skip ignored folders at any level
        if (IGNORED_FOLDERS.has(lowerName) && lowerName !== 'subs') {
          continue;
        }
        // Handle Subs directories - collect subtitle files
        if (lowerName === 'subs') {
          collectSubtitles(fullPath, subtitles);
          continue;
        }
        walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        // Skip copy files
        if (entry.name.includes(' - Copy')) continue;

        const ext = path.extname(entry.name).toLowerCase();
        if (VIDEO_EXTENSIONS.has(ext)) {
          const stat = fs.statSync(fullPath);
          videos.push({
            filePath: fullPath,
            fileName: entry.name,
            relativePath: path.relative(mediaRoot, fullPath).replace(/\\/g, '/'),
            extension: ext,
            sizeMB: Math.round(stat.size / (1024 * 1024)),
            mtimeMs: stat.mtimeMs,
          });
        }
      }
    }
  }

  const moviesDir = path.join(mediaRoot, 'Movies').replace(/\\/g, '/');
  const tvDir = path.join(mediaRoot, 'TV Shows').replace(/\\/g, '/');

  if (fs.existsSync(moviesDir)) walk(moviesDir);
  if (fs.existsSync(tvDir)) walk(tvDir);

  return { videos, subtitles };
}

function collectSubtitles(subsDir: string, subtitles: Map<string, string[]>) {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(subsDir, { withFileTypes: true });
  } catch (err) {
    metrics.log('warn', 'scanner', `Cannot read subs directory, skipping: ${subsDir}`);
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(subsDir, entry.name).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      // Each subfolder is named after an episode, contains .srt files
      const episodeBaseName = entry.name;
      const srtFiles: string[] = [];
      try {
        const srtEntries = fs.readdirSync(fullPath, { withFileTypes: true });
        for (const srt of srtEntries) {
          if (srt.isFile() && srt.name.toLowerCase().endsWith('.srt')) {
            srtFiles.push(path.join(fullPath, srt.name).replace(/\\/g, '/'));
          }
        }
      } catch (err) {
        metrics.log('warn', 'scanner', `Cannot read srt directory, skipping: ${fullPath}`);
      }
      if (srtFiles.length > 0) {
        subtitles.set(episodeBaseName, srtFiles);
      }
    }
  }
}
