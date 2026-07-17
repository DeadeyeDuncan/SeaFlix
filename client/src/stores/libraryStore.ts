import { create } from 'zustand';
import api from '../api/client';

interface TmdbMetadata {
  posterPath: string | null;
  backdropPath: string | null;
  /** Up to 10 each, English/textless, top-voted; primary is element 0. Absent for unmatched/pre-upgrade entries. */
  images?: { posters: string[]; backdrops: string[] };
  overview: string;
  genres: string[];
  rating: number;
  voteAverage?: number;
  releaseDate: string;
  originalLanguage?: string;
  keywords?: string[];
  episodeName?: string;
  episodeOverview?: string;
  stillPath?: string;
  trailerKey?: string;
  cast?: { id: number; name: string; character: string; profilePath: string | null }[];
  director?: string;
}

export interface Movie {
  id: string;
  type: 'movie';
  title: string;
  year?: number;
  filePath: string;
  fileName: string;
  fileExtension: string;
  fileSizeMB: number;
  canPlayInBrowser: boolean;
  tmdbId?: number;
  tmdbData?: TmdbMetadata;
  subtitles: { language: string; filePath: string; label: string }[];
}

export interface Episode {
  id: string;
  type: 'tvshow';
  title: string;
  showId: string;
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle?: string;
  filePath: string;
  fileName: string;
  fileExtension: string;
  fileSizeMB: number;
  canPlayInBrowser: boolean;
  tmdbId?: number;
  tmdbData?: TmdbMetadata;
  subtitles: { language: string; filePath: string; label: string }[];
}

export interface Season {
  seasonNumber: number;
  episodes: Episode[];
}

export interface ContinueWatchingItem {
  id: string;
  type: 'movie' | 'tvshow';
  title: string;
  tmdbData?: TmdbMetadata;
  canPlayInBrowser: boolean;
  progress: { currentTime: number; duration: number };
  // Episode-specific enriched fields
  showId?: string;
  showTitle?: string;
  showPoster?: string | null;
  showBackdrop?: string | null;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeTitle?: string;
}

export interface TvShow {
  id: string;
  title: string;
  folderPath: string;
  tmdbId?: number;
  tmdbData?: TmdbMetadata;
  seasons: Season[];
}

interface LibraryState {
  movies: Movie[];
  tvShows: TvShow[];
  genres: string[];
  continueWatching: ContinueWatchingItem[];
  nextUp: ContinueWatchingItem[];
  recentlyAdded: (Movie | TvShow)[];
  isLoading: boolean;
  error: string | null;
  fetchLibrary: () => Promise<void>;
  getShowById: (id: string) => TvShow | undefined;
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  movies: [],
  tvShows: [],
  genres: [],
  continueWatching: [],
  nextUp: [],
  recentlyAdded: [],
  isLoading: false,
  error: null,

  fetchLibrary: async () => {
    set({ isLoading: true, error: null });
    try {
      const { data } = await api.get('/library');
      set({
        movies: data.movies,
        tvShows: data.tvShows,
        genres: data.genres,
        continueWatching: data.continueWatching || [],
        nextUp: data.nextUp || [],
        recentlyAdded: data.recentlyAdded || [],
        isLoading: false,
      });
    } catch (err: any) {
      set({ error: err.message, isLoading: false });
    }
  },

  getShowById: (id: string) => {
    return get().tvShows.find(s => s.id === id);
  },
}));
