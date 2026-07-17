import chokidar from 'chokidar';
import type { FSWatcher } from 'chokidar';
import path from 'path';
import fs from 'fs';
import { config } from '../config.js';
import { scanLibrary } from '../scanner/index.js';
import { metrics } from './metricsService.js';
import { controlService } from './controlService.js';

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let watcher: FSWatcher | null = null;

export function stopWatcher() {
  if (watcher) {
    watcher.close();
    watcher = null;
    metrics.log('info', 'watcher', 'File watcher stopped');
  }
}

export function startWatcher() {
  const watchPaths = [
    path.join(config.mediaRoot, 'Movies'),
    path.join(config.mediaRoot, 'TV Shows'),
  ];

  watcher = chokidar.watch(watchPaths, {
    ignored: [
      /(^|[\/\\])Unsorted($|[\/\\])/,
      /(^|[\/\\])node_modules($|[\/\\])/,
      /\.srt$/,
    ],
    persistent: true,
    ignoreInitial: true,
    awaitWriteFinish: {
      stabilityThreshold: 5000,
      pollInterval: 1000,
    },
  });

  const triggerRescan = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(async () => {
      metrics.log('info', 'watcher', 'File changes detected, rescanning library...');
      try {
        await scanLibrary();
      } catch (err) {
        metrics.log('error', 'watcher', `Rescan failed: ${err}`);
      }
    }, 5000);
  };

  watcher.on('add', (filePath: string) => {
    if (/\.(mp4|mkv)$/i.test(filePath)) {
      metrics.log('info', 'watcher', `New video detected: ${path.basename(filePath)}`);
      // Track for "Recently Added"
      const relativePath = path.relative(config.mediaRoot, filePath).replace(/\\/g, '/');
      const isMovie = relativePath.startsWith('Movies/');
      try {
        const stat = fs.statSync(filePath);
        controlService.addRecentFile({
          fileName: path.basename(filePath),
          relativePath,
          type: isMovie ? 'movie' : 'tvshow',
          addedAt: Date.now(),
          sizeMB: Math.round(stat.size / 1048576 * 10) / 10,
        });
      } catch (e: any) { metrics.log('warn', 'watcher', e?.message || 'failed to stat new video file'); }
      triggerRescan();
    }
  });

  watcher.on('unlink', (filePath: string) => {
    if (/\.(mp4|mkv)$/i.test(filePath)) {
      metrics.log('info', 'watcher', `Video removed: ${path.basename(filePath)}`);
      triggerRescan();
    }
  });

  metrics.log('info', 'watcher', 'File watcher started');
}
