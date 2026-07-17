import { Router, Request, Response } from 'express';
import path from 'path';
import { controlService } from '../services/controlService.js';
import { progressService } from '../services/progressService.js';
import { libraryService } from '../services/libraryService.js';
import { scanLibrary } from '../scanner/index.js';
import { metrics } from '../services/metricsService.js';
import { proxyService } from '../services/proxyService.js';
import { config } from '../config.js';
import type { Episode } from '../types/library.js';
import { atomicWriteSync } from '../utils/atomicWrite.js';
import { loadVersioned, toVersionedJSON } from '../utils/versionedData.js';
import { clampFloat, clampInt } from '../utils/validate.js';

export const controlRouter = Router();

// Hidden recently-added items (persisted to disk)
const HIDDEN_RECENT_FILE = path.join(config.dataDir, 'hidden-recent.json');
const HIDDEN_RECENT_VERSION = 1;
let hiddenRecentIds: Set<string> = new Set(
  loadVersioned<string[]>({ filePath: HIDDEN_RECENT_FILE, currentVersion: HIDDEN_RECENT_VERSION, defaultValue: [] })
);

function saveHiddenRecent() {
  atomicWriteSync(HIDDEN_RECENT_FILE, toVersionedJSON([...hiddenRecentIds], HIDDEN_RECENT_VERSION));
}

export function getHiddenRecentIds(): Set<string> {
  return hiddenRecentIds;
}

// Get full control state (includes continue watching for dashboard management)
controlRouter.get('/state', (_req: Request, res: Response) => {
  try {
    const state = controlService.getState();
    const health = controlService.getHealthChecks();

    // Enrich continue watching for dashboard
    const cwProgress = progressService.getContinueWatching();
    const inProgressShowIds = new Set<string>();
    const continueWatching = cwProgress.map(p => {
      const item = libraryService.getById(p.mediaId);
      const entry: Record<string, unknown> = {
        mediaId: p.mediaId,
        title: item?.title || p.mediaId,
        type: item?.type || 'unknown',
        currentTime: p.currentTime,
        duration: p.duration,
        updatedAt: p.updatedAt,
        percent: p.duration > 0 ? Math.round(p.currentTime / p.duration * 100) : 0,
      };
      if (item?.type === 'tvshow' && 'showId' in item) {
        const ep = item as Episode;
        entry.seasonNumber = ep.seasonNumber;
        entry.episodeNumber = ep.episodeNumber;
        inProgressShowIds.add(ep.showId);
        const show = libraryService.getShowById(ep.showId);
        if (show) entry.showTitle = show.title;
      }
      return entry;
    });

    // Next Up: shows where last episode was completed, show next unwatched
    const recentlyCompleted = progressService.getRecentlyCompleted();
    const nextUp: Record<string, unknown>[] = [];
    for (const p of recentlyCompleted) {
      const item = libraryService.getById(p.mediaId);
      if (!item || item.type !== 'tvshow' || !('showId' in item)) continue;
      const ep = item as Episode;
      if (inProgressShowIds.has(ep.showId)) continue;
      inProgressShowIds.add(ep.showId);
      const nextEp = libraryService.getNextEpisode(ep);
      if (!nextEp) continue;
      const show = libraryService.getShowById(ep.showId);
      nextUp.push({
        mediaId: p.mediaId,
        completedMediaId: p.mediaId,
        nextMediaId: nextEp.id,
        title: nextEp.title,
        showTitle: show?.title,
        seasonNumber: nextEp.seasonNumber,
        episodeNumber: nextEp.episodeNumber,
      });
    }

    // Recently Added (filtered by hidden list)
    const recentlyAdded = libraryService.getRecentlyAdded()
      .filter(item => !hiddenRecentIds.has(item.id))
      .map(item => ({
        id: item.id,
        title: item.title,
        type: 'type' in item ? (item as { type: string }).type : 'tvshow',
      }));

    res.json({ ...state, health, continueWatching, nextUp, recentlyAdded });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

// Trigger library rescan
controlRouter.post('/rescan', async (_req: Request, res: Response) => {
  metrics.log('info', 'control', 'Manual library rescan triggered');
  res.json({ ok: true, message: 'Rescan started' });
  try {
    await scanLibrary();
  } catch (err) {
    metrics.log('error', 'control', `Rescan failed: ${err}`);
  }
});

// Server restart
controlRouter.post('/restart', (_req: Request, res: Response) => {
  metrics.log('info', 'control', 'Server restart requested');
  res.json({ ok: true, message: 'Restarting...' });
  setTimeout(() => {
    process.exit(0); // Process manager or npm script will restart
  }, 500);
});

// Disk usage
controlRouter.get('/disk', (_req: Request, res: Response) => {
  res.json(controlService.getDisk());
});

// Connected clients
controlRouter.get('/clients', (_req: Request, res: Response) => {
  res.json(controlService.getClients());
});

// Health checks
controlRouter.get('/health', (_req: Request, res: Response) => {
  try {
    res.json(controlService.getHealthChecks());
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

// Recent files
controlRouter.get('/recent', (_req: Request, res: Response) => {
  res.json(controlService.getRecentFiles());
});

// Bandwidth limits
controlRouter.get('/bandwidth', (_req: Request, res: Response) => {
  res.json(controlService.getBandwidth());
});

controlRouter.put('/bandwidth', (req: Request, res: Response) => {
  const perStreamLimitMbps = clampFloat(req.body.perStreamLimitMbps, 0, 10000, 0);
  const totalLimitMbps = clampFloat(req.body.totalLimitMbps, 0, 10000, 0);
  controlService.setBandwidth({ perStreamLimitMbps, totalLimitMbps });
  res.json(controlService.getBandwidth());
});

// Scheduled scan
controlRouter.get('/schedule', (_req: Request, res: Response) => {
  res.json(controlService.getSchedule());
});

controlRouter.put('/schedule', (req: Request, res: Response) => {
  const { enabled } = req.body;
  const intervalHours = clampInt(req.body.intervalHours, 1, 168, 6);
  controlService.setSchedule(!!enabled, intervalHours);
  res.json(controlService.getSchedule());
});

// Clear transcode cache
controlRouter.post('/clear-cache', (_req: Request, res: Response) => {
  const result = controlService.clearTranscodeCache();
  res.json(result);
});

// Active transcodes
controlRouter.get('/transcodes', (_req: Request, res: Response) => {
  res.json(controlService.getTranscodes());
});

// Proxy (Caddy) management
controlRouter.get('/proxy', (_req: Request, res: Response) => {
  res.json(proxyService.getStatus());
});

controlRouter.post('/proxy/start', (_req: Request, res: Response) => {
  const result = proxyService.start();
  res.json(result);
});

controlRouter.post('/proxy/stop', (_req: Request, res: Response) => {
  const result = proxyService.stop();
  res.json(result);
});

// Hide a recently added item
controlRouter.post('/hide-recent/:id', (req: Request, res: Response) => {
  hiddenRecentIds.add(String(req.params.id));
  saveHiddenRecent();
  res.json({ success: true });
});
