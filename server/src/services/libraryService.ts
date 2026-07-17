import fs from 'fs';
import type { Movie, TvShow, Episode, Season } from '../types/library.js';
import { metrics } from './metricsService.js';

class LibraryService {
  private movies: Movie[] = [];
  private tvShows: TvShow[] = [];
  private allItems: Map<string, Movie | Episode> = new Map();

  setMovies(movies: Movie[]) {
    this.movies = movies;
    this.rebuildIndex();
  }

  setShows(showMap: Map<string, { title: string; folderPath: string; year?: number; episodes: Episode[]; tmdbId?: number; tmdbData?: import('../types/library.js').TmdbMetadata }>) {
    this.tvShows = [];
    for (const [showId, show] of showMap) {
      // Group episodes by season
      const seasonMap = new Map<number, Episode[]>();
      for (const ep of show.episodes) {
        if (!seasonMap.has(ep.seasonNumber)) {
          seasonMap.set(ep.seasonNumber, []);
        }
        seasonMap.get(ep.seasonNumber)!.push(ep);
      }

      // Sort episodes within each season
      const seasons: Season[] = [...seasonMap.entries()]
        .sort(([a], [b]) => a - b)
        .map(([seasonNumber, episodes]) => ({
          seasonNumber,
          episodes: episodes.sort((a, b) => a.episodeNumber - b.episodeNumber),
        }));

      const tvShow: TvShow = {
        id: showId,
        title: show.title,
        folderPath: show.folderPath,
        tmdbId: show.tmdbId ?? show.episodes[0]?.tmdbId,
        tmdbData: (() => {
          const src = show.tmdbData ?? show.episodes[0]?.tmdbData;
          return src
            ? {
                posterPath: src.posterPath,
                backdropPath: src.backdropPath,
                overview: src.overview,
                genres: src.genres,
                rating: src.rating,
                releaseDate: src.releaseDate,
                originalLanguage: src.originalLanguage,
                keywords: src.keywords,
              }
            : undefined;
        })(),
        seasons,
      };
      this.tvShows.push(tvShow);
    }

    this.tvShows.sort((a, b) => a.title.localeCompare(b.title));
    this.rebuildIndex();
  }

  private rebuildIndex() {
    this.allItems.clear();
    for (const movie of this.movies) {
      this.allItems.set(movie.id, movie);
    }
    for (const show of this.tvShows) {
      for (const season of show.seasons) {
        for (const ep of season.episodes) {
          this.allItems.set(ep.id, ep);
        }
      }
    }
  }

  getMovies(): Movie[] {
    return [...this.movies];
  }

  getTvShows(): TvShow[] {
    return [...this.tvShows];
  }

  getById(id: string): Movie | Episode | undefined {
    return this.allItems.get(id);
  }

  getShowById(id: string): TvShow | undefined {
    return this.tvShows.find(s => s.id === id);
  }

  getNextEpisode(ep: Episode): Episode | null {
    const show = this.tvShows.find(s => s.id === ep.showId);
    if (!show) return null;
    const season = show.seasons.find(s => s.seasonNumber === ep.seasonNumber);
    if (season) {
      const idx = season.episodes.findIndex(e => e.id === ep.id);
      if (idx >= 0 && idx < season.episodes.length - 1) return season.episodes[idx + 1];
    }
    // First episode of next season
    const nextSeason = show.seasons.find(s => s.seasonNumber === ep.seasonNumber + 1);
    return nextSeason?.episodes[0] || null;
  }

  getAllGenres(): string[] {
    const genres = new Set<string>();
    for (const movie of this.movies) {
      this.injectSyntheticGenres(movie.tmdbData);
      movie.tmdbData?.genres?.forEach(g => genres.add(g));
    }
    for (const show of this.tvShows) {
      this.injectSyntheticGenres(show.tmdbData);
      show.tmdbData?.genres?.forEach(g => genres.add(g));
    }
    return [...genres].sort();
  }

  /** Add "Anime" or "Cartoon" to items with Animation genre based on original language */
  private injectSyntheticGenres(tmdbData?: { genres?: string[]; originalLanguage?: string }) {
    if (!tmdbData?.genres?.includes('Animation')) return;
    if (tmdbData.originalLanguage === 'ja') {
      if (!tmdbData.genres.includes('Anime')) tmdbData.genres.push('Anime');
    } else {
      if (!tmdbData.genres.includes('Cartoon')) tmdbData.genres.push('Cartoon');
    }
  }

  search(query: string): (Movie | TvShow)[] {
    const lower = query.toLowerCase();
    const tokens = lower.split(/\s+/).filter(Boolean);
    const results: { item: Movie | TvShow; score: number }[] = [];

    const scoreItem = (item: Movie | TvShow, title: string, genres: string[], overview: string) => {
      let score = 0;
      const titleLower = title.toLowerCase();
      for (const token of tokens) {
        if (titleLower.includes(token)) score += 10;
        if (genres.some(g => g.toLowerCase().includes(token))) score += 3;
        if (overview.toLowerCase().includes(token)) score += 1;
      }
      return score;
    };

    for (const movie of this.movies) {
      const score = scoreItem(movie, movie.title, movie.tmdbData?.genres || [], movie.tmdbData?.overview || '');
      if (score > 0) results.push({ item: movie, score });
    }

    for (const show of this.tvShows) {
      const score = scoreItem(show, show.title, show.tmdbData?.genres || [], show.tmdbData?.overview || '');
      if (score > 0) results.push({ item: show, score });
    }

    return results.sort((a, b) => b.score - a.score).map(r => r.item);
  }

  getRecentlyAdded(): (Movie | TvShow)[] {
    const items: { item: Movie | TvShow; addedAt: number }[] = [];

    // Collect movies with file mtime
    for (const movie of this.movies) {
      try {
        const stat = fs.statSync(movie.filePath);
        items.push({ item: { ...movie, addedAt: stat.mtimeMs } as any, addedAt: stat.mtimeMs });
      } catch (e: any) {
        metrics.log('warn', 'library', e?.message || 'failed to stat movie file');
      }
    }

    // Collect one representative episode per TV show (most recent file)
    for (const show of this.tvShows) {
      let latestMtime = 0;
      for (const season of show.seasons) {
        for (const ep of season.episodes) {
          try {
            const stat = fs.statSync(ep.filePath);
            if (stat.mtimeMs > latestMtime) {
              latestMtime = stat.mtimeMs;
            }
          } catch (e: any) {
            metrics.log('warn', 'library', e?.message || 'failed to stat episode file');
          }
        }
      }
      if (latestMtime > 0) {
        items.push({ item: { ...show, addedAt: latestMtime } as any, addedAt: latestMtime });
      }
    }

    // Only include items added within the last 30 days
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const recent = items.filter(i => i.addedAt > thirtyDaysAgo);

    // Sort by most recent first, return top 20
    recent.sort((a, b) => b.addedAt - a.addedAt);
    return recent.slice(0, 20).map(i => i.item);
  }

  getCollections(): { title: string; items: (Movie | TvShow)[] }[] {
    const collections: { title: string; items: (Movie | TvShow)[] }[] = [];
    const allMovies = this.getMovies();
    const allShows = this.getTvShows();
    const all: (Movie | TvShow)[] = [...allMovies, ...allShows];

    // Top Rated (rating >= 8)
    const topRated = all.filter(i => (i.tmdbData?.rating || 0) >= 8);
    if (topRated.length >= 3) collections.push({ title: 'Top Rated', items: topRated });

    // Decade groups
    const decades = new Map<string, (Movie | TvShow)[]>();
    for (const item of all) {
      const year = item.tmdbData?.releaseDate ? new Date(item.tmdbData.releaseDate).getFullYear() : null;
      if (!year) continue;
      const decade = `${Math.floor(year / 10) * 10}s`;
      if (!decades.has(decade)) decades.set(decade, []);
      decades.get(decade)!.push(item);
    }
    for (const [decade, items] of [...decades.entries()].sort((a, b) => b[0].localeCompare(a[0]))) {
      if (items.length >= 3) collections.push({ title: decade, items });
    }

    return collections;
  }

  getSnapshot() {
    return { movies: this.movies, tvShows: this.tvShows };
  }
}

export const libraryService = new LibraryService();
