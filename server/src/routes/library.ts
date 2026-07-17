import { Router } from 'express';
import { libraryService } from '../services/libraryService.js';
import { progressService } from '../services/progressService.js';
import { skipIntroService } from '../services/skipIntroService.js';
import { getHiddenRecentIds } from './control.js';

export const libraryRouter = Router();

libraryRouter.get('/', (_req, res) => {
  const movies = libraryService.getMovies();
  const tvShows = libraryService.getTvShows();
  const genres = libraryService.getAllGenres();

  // Continue watching: only in-progress items (2-90% watched)
  const continueWatchingProgress = progressService.getContinueWatching();
  const continueWatching: Record<string, unknown>[] = [];
  const inProgressShowIds = new Set<string>();

  for (const p of continueWatchingProgress) {
    const item = libraryService.getById(p.mediaId);
    if (!item) continue;
    const enriched: Record<string, unknown> = {
      ...item,
      progress: { currentTime: p.currentTime, duration: p.duration },
    };
    if (item.type === 'tvshow' && 'showId' in item) {
      const ep = item as import('../types/library.js').Episode;
      inProgressShowIds.add(ep.showId);
      const show = libraryService.getShowById(ep.showId);
      if (show) {
        enriched.showTitle = show.title;
        enriched.showPoster = show.tmdbData?.posterPath || null;
        enriched.showBackdrop = show.tmdbData?.backdropPath || null;
      }
    }
    continueWatching.push(enriched);
  }

  // Next up: shows where the last episode was completed — show the next unwatched episode
  const recentlyCompleted = progressService.getRecentlyCompleted();
  const nextUp: Record<string, unknown>[] = [];

  for (const p of recentlyCompleted) {
    const item = libraryService.getById(p.mediaId);
    if (!item || item.type !== 'tvshow' || !('showId' in item)) continue;
    const ep = item as import('../types/library.js').Episode;
    if (inProgressShowIds.has(ep.showId)) continue; // already in continue watching
    inProgressShowIds.add(ep.showId); // dedupe

    const nextEp = libraryService.getNextEpisode(ep);
    if (!nextEp) continue;

    const show = libraryService.getShowById(ep.showId);
    nextUp.push({
      ...nextEp,
      progress: { currentTime: 0, duration: 0 },
      showTitle: show?.title,
      showPoster: show?.tmdbData?.posterPath || null,
      showBackdrop: show?.tmdbData?.backdropPath || null,
    });
  }

  const recentlyAdded = libraryService.getRecentlyAdded().filter(i => !getHiddenRecentIds().has(i.id));

  res.json({
    movies,
    tvShows,
    genres,
    continueWatching,
    nextUp,
    recentlyAdded,
  });
});

libraryRouter.get('/collections', (_req, res) => {
  res.json(libraryService.getCollections());
});

libraryRouter.get('/show/:showId', (req, res) => {
  const show = libraryService.getShowById(req.params.showId);
  if (!show) {
    return res.status(404).json({ error: 'Show not found' });
  }
  res.json(show);
});

libraryRouter.get('/item/:id', (req, res) => {
  const item = libraryService.getById(req.params.id);
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }
  res.json(item);
});

libraryRouter.get('/skip-intro/:showId', (req, res) => {
  const cfg = skipIntroService.getSkipConfig(req.params.showId);
  res.json(cfg || { introDuration: 0 });
});

libraryRouter.put('/skip-intro/:showId', (req, res) => {
  const introDuration = Math.max(0, Math.min(600, Number(req.body.introDuration) || 0));
  const outroDuration = req.body.outroDuration ? Math.max(0, Math.min(600, Number(req.body.outroDuration) || 0)) : undefined;
  skipIntroService.setSkipConfig(req.params.showId, { introDuration, outroDuration });
  res.json({ ok: true });
});
