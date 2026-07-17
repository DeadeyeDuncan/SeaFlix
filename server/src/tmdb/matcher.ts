import * as tmdbClient from './client.js';
import { getTvSeasons, type TmdbSeason } from './client.js';
import * as cache from './cache.js';
import { stripParenthetical } from '../scanner/parsers/patterns.js';
import { metrics } from '../services/metricsService.js';
import { prefetchImages } from '../services/imagePrefetch.js';
import { heuristicSeason } from '../ollama/seasonResolver.js';
import { hasOllama, resolveSeasons } from '../ollama/client.js';
import type { Movie, Episode, TmdbMetadata } from '../types/library.js';

function toTmdbMetadata(details: any, type: 'movie' | 'tv'): TmdbMetadata {
  return {
    posterPath: details.poster_path,
    backdropPath: details.backdrop_path,
    overview: details.overview || '',
    genres: (details.genres || []).map((g: any) => g.name),
    rating: details.vote_average || 0,
    releaseDate: type === 'movie'
      ? details.release_date || ''
      : details.first_air_date || '',
    originalLanguage: details.original_language || undefined,
  };
}

/** Merge fetched image lists with the primary image forced to the front, deduped. */
export function buildImages(
  primary: { posterPath: string | null; backdropPath: string | null },
  fetched: { posters: string[]; backdrops: string[] },
): { posters: string[]; backdrops: string[] } {
  const withPrimaryFirst = (p: string | null, list: string[]): string[] =>
    p ? [p, ...list.filter((x) => x !== p)] : [...list];
  return {
    posters: withPrimaryFirst(primary.posterPath, fetched.posters),
    backdrops: withPrimaryFirst(primary.backdropPath, fetched.backdrops),
  };
}

async function findBestMovieMatch(title: string, year?: number): Promise<{ tmdbId: number; metadata: TmdbMetadata } | null> {
  // Try with year first
  let results = year ? await tmdbClient.searchMovie(title, year) : [];
  if (results.length === 0) {
    results = await tmdbClient.searchMovie(title);
  }

  // Progressively shorter title as fallback
  if (results.length === 0 && title.includes(' ')) {
    const words = title.split(' ');
    for (let len = words.length - 1; len >= 2; len--) {
      results = await tmdbClient.searchMovie(words.slice(0, len).join(' '));
      if (results.length > 0) break;
    }
  }

  if (results.length === 0) return null;

  // Score by similarity - prefer exact title + year match
  const best = results[0]; // TMDB usually returns best match first
  const details = await tmdbClient.getMovieDetails(best.id);
  return {
    tmdbId: best.id,
    metadata: toTmdbMetadata(details, 'movie'),
  };
}

async function findBestTvMatch(title: string, year?: number): Promise<{ tmdbId: number; metadata: TmdbMetadata } | null> {
  let results = year ? await tmdbClient.searchTv(title, year) : [];
  if (results.length === 0) {
    results = await tmdbClient.searchTv(title);
  }

  if (results.length === 0 && title.includes(' ')) {
    const words = title.split(' ');
    for (let len = words.length - 1; len >= 2; len--) {
      results = await tmdbClient.searchTv(words.slice(0, len).join(' '));
      if (results.length > 0) break;
    }
  }

  if (results.length === 0) return null;

  const best = results[0];
  const details = await tmdbClient.getTvDetails(best.id);
  return {
    tmdbId: best.id,
    metadata: toTmdbMetadata(details, 'tv'),
  };
}

const HEURISTIC_ACCEPT = 0.8;

/**
 * Assign real season numbers to episodes that entered scanning with seasonNumber === -1
 * (anime packs with arc-named folders). Mutates `episodes` in place.
 * Tier 1: deterministic heuristic. Tier 2: Ollama (only for low-confidence folders,
 * only if useOllama). Fallback: prefer the heuristic's own best (sub-threshold) guess
 * if that season is still unused, else smallest unused season number, by folder order.
 */
export async function resolveUnresolvedSeasons(
  episodes: { seasonNumber: number; seasonFolder?: string; fileName?: string }[],
  seasons: TmdbSeason[],
  showTitle: string,
  year: number | undefined,
  useOllama: boolean
): Promise<void> {
  // Identify unresolved anime episodes by their arc-folder marker, NOT a -1
  // sentinel: the analyzer defaults the visible season to 1 (so nothing leaks
  // pre-enrichment / with no TMDB key), and this resolver overwrites it.
  const unresolved = episodes.filter((e) => e.seasonFolder != null);
  if (unresolved.length === 0 || seasons.length === 0) {
    // No arc folders to resolve, or no TMDB season data: episodes keep the
    // analyzer's season-1 default — nothing to do.
    return;
  }

  // Smallest real TMDB season — the only safe fallback when arc folders outnumber
  // unused seasons; never invent a season number outside the TMDB list.
  const minSeason = Math.min(...seasons.map((s) => s.season_number));

  // Group by arc folder.
  const byFolder = new Map<string, typeof unresolved>();
  for (const e of unresolved) {
    const arr = byFolder.get(e.seasonFolder!) || [];
    arr.push(e);
    byFolder.set(e.seasonFolder!, arr);
  }

  const resolved = new Map<string, number>(); // folder -> season_number
  const lowConfidence: { folderName: string; episodeCount: number; bestGuess: number | null }[] = [];

  // Tier 1: heuristic.
  for (const [folder, eps] of byFolder) {
    const guess = heuristicSeason({ folderName: folder, episodeCount: eps.length }, seasons);
    if (guess && guess.confidence >= HEURISTIC_ACCEPT) {
      resolved.set(folder, guess.seasonNumber);
    } else {
      lowConfidence.push({ folderName: folder, episodeCount: eps.length, bestGuess: guess?.seasonNumber ?? null });
    }
  }

  // Tier 2: Ollama, only for the folders the heuristic could not confidently resolve.
  if (lowConfidence.length > 0 && useOllama && hasOllama()) {
    const valid = new Set(seasons.map((s) => s.season_number));
    const out = await resolveSeasons({
      showTitle,
      year,
      tmdbSeasons: seasons,
      arcFolders: lowConfidence.map((f) => ({
        folderName: f.folderName,
        episodeCount: f.episodeCount,
        sampleFilenames: (byFolder.get(f.folderName) || []).slice(0, 2).map((e) => e.fileName || ''),
      })),
    });
    if (out) {
      for (const m of out) {
        if (m.seasonNumber !== null && valid.has(m.seasonNumber) && !resolved.has(m.folder)) {
          resolved.set(m.folder, m.seasonNumber);
        }
      }
    }
  }

  // Fallback: prefer the heuristic's best (sub-threshold) guess if that season number
  // is still unused; otherwise fall back to smallest unused season number, by folder order.
  const bestGuessByFolder = new Map(lowConfidence.map((f) => [f.folderName, f.bestGuess]));
  const used = new Set(resolved.values());
  const stillUnresolved = [...byFolder.keys()].filter((f) => !resolved.has(f)).sort();
  const available = seasons.map((s) => s.season_number).filter((n) => !used.has(n)).sort((a, b) => a - b);
  for (const folder of stillUnresolved) {
    const guess = bestGuessByFolder.get(folder) ?? null;
    if (guess !== null && available.includes(guess)) {
      resolved.set(folder, guess);
      available.splice(available.indexOf(guess), 1);
      continue;
    }
    const n = available.shift();
    resolved.set(folder, n ?? minSeason);
  }

  // Write back.
  for (const e of unresolved) {
    e.seasonNumber = resolved.get(e.seasonFolder!) ?? minSeason;
  }
}

export async function matchAllWithTmdb(
  movies: Movie[],
  shows: Map<string, { title: string; folderPath: string; year?: number; episodes: Episode[]; tmdbId?: number; tmdbData?: TmdbMetadata }>,
  onItem?: () => void,
): Promise<void> {
  // Match movies
  for (const movie of movies) {
    const cacheKey = movie.title.toLowerCase();
    const cached = cache.getCachedMovie(cacheKey);
    if (cached) {
      movie.tmdbId = cached.tmdbId;
      movie.tmdbData = cached.data;
      onItem?.();
      continue;
    }

    try {
      const match = await findBestMovieMatch(movie.title, movie.year);
      if (match) {
        // Fetch trailers, credits, keywords, and images in parallel
        const [videos, credits, keywords, images] = await Promise.all([
          tmdbClient.getMovieVideos(match.tmdbId),
          tmdbClient.getMovieCredits(match.tmdbId),
          tmdbClient.getMovieKeywords(match.tmdbId),
          tmdbClient.getMovieImages(match.tmdbId),
        ]);
        match.metadata.trailerKey = videos[0]?.key || undefined;
        match.metadata.cast = credits.cast;
        match.metadata.director = credits.director || undefined;
        match.metadata.keywords = keywords.length > 0 ? keywords : undefined;
        match.metadata.images = buildImages(match.metadata, images);

        movie.tmdbId = match.tmdbId;
        movie.tmdbData = match.metadata;
        cache.setCachedMovie(cacheKey, match.tmdbId, match.metadata);
        void prefetchImages(match.metadata.images);
        metrics.log('info', 'tmdb', `Movie matched: "${movie.title}" -> TMDB #${match.tmdbId}`);
      } else {
        metrics.log('info', 'tmdb', `Movie not found: "${movie.title}"`);
      }
    } catch (err) {
      // Fetch failed (most often TMDB unreachable / offline). Fall back to a
      // stale cached entry if we have one so descriptions survive offline.
      const stale = cache.getStaleMovie(cacheKey);
      if (stale) {
        movie.tmdbId = stale.tmdbId;
        movie.tmdbData = stale.data;
        metrics.log('warn', 'tmdb', `Movie "${movie.title}": TMDB unreachable, serving cached metadata`);
      } else {
        metrics.log('error', 'tmdb', `Movie match failed for "${movie.title}": ${err}`);
      }
    }
    onItem?.();
  }

  // Match TV shows
  for (const [showId, show] of shows) {
    const cacheKey = show.title.toLowerCase();
    const cached = cache.getCachedTvShow(cacheKey);

    let tmdbId: number | undefined;
    let showMetadata: TmdbMetadata | undefined;

    if (cached) {
      tmdbId = cached.tmdbId;
      showMetadata = cached.data;
    } else {
      try {
        const searchTitle = stripParenthetical(show.title);
        const match = await findBestTvMatch(searchTitle, show.year);
        if (match) {
          // Fetch trailers, credits, keywords, and images in parallel
          const [videos, credits, keywords, images] = await Promise.all([
            tmdbClient.getTvVideos(match.tmdbId),
            tmdbClient.getTvCredits(match.tmdbId),
            tmdbClient.getTvKeywords(match.tmdbId),
            tmdbClient.getTvImages(match.tmdbId),
          ]);
          match.metadata.trailerKey = videos[0]?.key || undefined;
          match.metadata.cast = credits.cast;
          match.metadata.director = credits.director || undefined;
          match.metadata.keywords = keywords.length > 0 ? keywords : undefined;
          match.metadata.images = buildImages(match.metadata, images);

          tmdbId = match.tmdbId;
          showMetadata = match.metadata;
          cache.setCachedTvShow(cacheKey, match.tmdbId, match.metadata);
          void prefetchImages(match.metadata.images);
          metrics.log('info', 'tmdb', `TV matched: "${show.title}" -> TMDB #${match.tmdbId}`);
        } else {
          metrics.log('info', 'tmdb', `TV not found: "${show.title}"`);
        }
      } catch (err) {
        // Fetch failed (most often TMDB unreachable / offline). Fall back to a
        // stale cached entry if we have one so descriptions survive offline.
        const stale = cache.getStaleTvShow(cacheKey);
        if (stale) {
          tmdbId = stale.tmdbId;
          showMetadata = stale.data;
          metrics.log('warn', 'tmdb', `TV "${show.title}": TMDB unreachable, serving cached metadata`);
        } else {
          metrics.log('error', 'tmdb', `TV match failed for "${show.title}": ${err}`);
        }
      }
    }

    if (!tmdbId || !showMetadata) {
      onItem?.();
      continue;
    }

    // Set show-level TMDB data (trailer, cast, backdrop, genres, etc.)
    show.tmdbId = tmdbId;
    show.tmdbData = showMetadata;

    // Episodes only need display + episode-specific fields. Copying the full
    // showMetadata (cast/keywords/images arrays) onto every episode bloated
    // /api/library by ~1.4 MB and is read by nobody (ShowDetailPage reads
    // cast/images from the show, not episodes).
    const episodeShowMeta: TmdbMetadata = {
      posterPath: showMetadata.posterPath,
      backdropPath: showMetadata.backdropPath,
      overview: '',
      genres: showMetadata.genres,
      rating: showMetadata.rating,
      releaseDate: showMetadata.releaseDate,
      originalLanguage: showMetadata.originalLanguage,
    };

    // Resolve anime arc-folder seasons before the per-season enrichment loop.
    if (show.episodes.some((e) => e.seasonFolder != null)) {
      try {
        const seasons = await getTvSeasons(tmdbId);
        await resolveUnresolvedSeasons(
          show.episodes,
          seasons,
          show.title,
          show.year,
          hasOllama()
        );
      } catch (err) {
        metrics.log('warn', 'tmdb', `season resolution failed for "${show.title}": ${err}`);
        for (const e of show.episodes) if (e.seasonNumber === -1) e.seasonNumber = 1;
      }
    }

    // Enrich episodes with TMDB season data
    const seasonNumbers = [...new Set(show.episodes.map(e => e.seasonNumber))];
    for (const seasonNum of seasonNumbers) {
      let seasonData = cache.getCachedSeason(tmdbId, seasonNum);
      if (!seasonData) {
        try {
          seasonData = await tmdbClient.getSeasonDetails(tmdbId, seasonNum);
          cache.setCachedSeason(tmdbId, seasonNum, seasonData);
        } catch (err) {
          // Offline / fetch failed — fall back to stale season data if cached.
          seasonData = cache.getStaleSeason(tmdbId, seasonNum);
          if (!seasonData) {
            metrics.log('warn', 'tmdb', `Failed to fetch season ${seasonNum} for show ${tmdbId}: ${err}`);
            continue;
          }
          metrics.log('warn', 'tmdb', `Season ${seasonNum} for show ${tmdbId}: TMDB unreachable, serving cached data`);
        }
      }

      if (seasonData?.episodes) {
        for (const ep of show.episodes.filter(e => e.seasonNumber === seasonNum)) {
          const tmdbEp = seasonData.episodes.find((te: any) => te.episode_number === ep.episodeNumber);
          if (tmdbEp) {
            ep.tmdbData = {
              ...episodeShowMeta,
              episodeName: tmdbEp.name,
              episodeOverview: tmdbEp.overview,
              stillPath: tmdbEp.still_path,
            };
          }
        }
      }
    }

    // Store show-level metadata on all episodes
    for (const ep of show.episodes) {
      ep.tmdbId = tmdbId;
      if (!ep.tmdbData) {
        ep.tmdbData = episodeShowMeta;
      }
    }
    onItem?.();
  }
}
