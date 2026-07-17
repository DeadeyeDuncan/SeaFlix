// Shared constants used across the app

/** TMDB image base URL — proxied through our server for offline caching */
export const TMDB_IMG = '/api/tmdb-image';

/** Progress thresholds */
export const PROGRESS_STARTED = 0.02;   // 2% — considered "started"
export const PROGRESS_COMPLETED = 0.9;  // 90% — considered "completed"

/** Media types */
export type MediaType = 'movie' | 'tvshow';
