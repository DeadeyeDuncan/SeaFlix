export interface MediaItem {
  id: string;
  type: 'movie' | 'tvshow';
  title: string;
  year?: number;
  filePath: string;
  fileName: string;
  fileExtension: string;
  fileSizeMB: number;
  canPlayInBrowser: boolean;
  tmdbId?: number;
  tmdbData?: TmdbMetadata;
}

export interface Movie extends MediaItem {
  type: 'movie';
  duration?: number;
  subtitles: SubtitleTrack[];
}

export interface TvShow {
  id: string;
  title: string;
  folderPath: string;
  tmdbId?: number;
  tmdbData?: TmdbMetadata;
  seasons: Season[];
}

export interface Season {
  seasonNumber: number;
  episodes: Episode[];
}

export interface Episode extends MediaItem {
  type: 'tvshow';
  showId: string;
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle?: string;
  /** For anime packs where the season is not in the filename: the season/arc
   *  subfolder name, used by the TMDB resolver to assign a real season_number.
   *  Present only while seasonNumber is unresolved (-1) or freshly resolved. */
  seasonFolder?: string;
  subtitles: SubtitleTrack[];
}

export interface SubtitleTrack {
  language: string;
  filePath: string;       // path to .srt file, or "embedded:<streamIndex>" for embedded subs
  label: string;
  embedded?: boolean;     // true if this is an embedded subtitle stream
  streamIndex?: number;   // ffmpeg stream index for embedded subs
  mediaFilePath?: string; // path to the video file (for embedded extraction)
}

export interface TmdbMetadata {
  posterPath: string | null;
  backdropPath: string | null;
  /** Up to 10 each, English/textless, top-voted; primary is element 0. Absent for unmatched/pre-upgrade entries. */
  images?: { posters: string[]; backdrops: string[] };
  overview: string;
  genres: string[];
  rating: number;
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

export interface WatchProgress {
  mediaId: string;
  currentTime: number;
  duration: number;
  completed: boolean;
  updatedAt: string;
}

export interface LibraryResponse {
  movies: Movie[];
  tvShows: TvShow[];
  genres: string[];
  continueWatching: (Movie | Episode)[];
  recentlyAdded: (Movie | TvShow)[];
}

export interface ParsedMovie {
  title: string;
  year?: number;
  filePath: string;
  fileName: string;
}

export interface ParsedEpisode {
  showName: string;
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle?: string;
  filePath: string;
  fileName: string;
}

export interface ScannedFile {
  filePath: string;
  fileName: string;
  relativePath: string;
  extension: string;
  sizeMB: number;
  mtimeMs: number;
}
