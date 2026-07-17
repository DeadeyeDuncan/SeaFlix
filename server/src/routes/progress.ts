import { Router } from 'express';
import { progressService } from '../services/progressService.js';
import { libraryService } from '../services/libraryService.js';
import { PROGRESS_STARTED } from '../utils/progressConstants.js';
import { clampFloat } from '../utils/validate.js';
import type { Episode } from '../types/library.js';

export const progressRouter = Router();

progressRouter.get('/', (_req, res) => {
  res.json(progressService.getAll());
});

progressRouter.get('/history', (_req, res) => {
  const allProgress = progressService.getAll();
  const historyItems: Record<string, unknown>[] = [];

  for (const [mediaId, p] of Object.entries(allProgress)) {
    // Filter to items with > 2% progress
    if (p.duration <= 0 || p.currentTime / p.duration <= PROGRESS_STARTED) continue;

    const item = libraryService.getById(mediaId);
    if (!item) continue;

    const entry: Record<string, unknown> = {
      mediaId,
      title: item.title,
      type: item.type,
      currentTime: p.currentTime,
      duration: p.duration,
      updatedAt: p.updatedAt,
      completed: p.completed,
      poster: item.tmdbData?.posterPath || null,
    };

    if (item.type === 'tvshow' && 'showId' in item) {
      const ep = item as Episode;
      entry.seasonNumber = ep.seasonNumber;
      entry.episodeNumber = ep.episodeNumber;
      const show = libraryService.getShowById(ep.showId);
      if (show) {
        entry.showTitle = show.title;
        entry.poster = show.tmdbData?.posterPath || null;
      }
    }

    historyItems.push(entry);
  }

  // Sort by updatedAt descending
  historyItems.sort((a, b) => new Date(b.updatedAt as string).getTime() - new Date(a.updatedAt as string).getTime());

  res.json(historyItems);
});

progressRouter.get('/:mediaId', (req, res) => {
  const progress = progressService.get(req.params.mediaId);
  if (!progress) {
    return res.status(404).json({ error: 'No progress found' });
  }
  res.json(progress);
});

progressRouter.delete('/:mediaId', (req, res) => {
  const deleted = progressService.delete(req.params.mediaId);
  if (!deleted) {
    return res.status(404).json({ error: 'No progress found' });
  }
  res.json({ success: true });
});

progressRouter.put('/:mediaId', (req, res) => {
  if (typeof req.body.currentTime !== 'number' || typeof req.body.duration !== 'number') {
    return res.status(400).json({ error: 'currentTime and duration are required numbers' });
  }

  const currentTime = clampFloat(req.body.currentTime, 0, 86400, 0);
  const duration = clampFloat(req.body.duration, 1, 86400, 1);
  if (currentTime > duration) return res.status(400).json({ error: 'currentTime exceeds duration' });

  const progress = progressService.update(req.params.mediaId, currentTime, duration);
  res.json(progress);
});
