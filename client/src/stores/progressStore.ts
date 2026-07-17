import { create } from 'zustand';
import api from '../api/client';
import { PROGRESS_COMPLETED } from '../utils/constants';

interface WatchProgress {
  mediaId: string;
  currentTime: number;
  duration: number;
  completed: boolean;
  updatedAt: string;
}

interface ProgressState {
  progress: Record<string, WatchProgress>;
  progressLoaded: boolean;
  fetchProgress: () => Promise<void>;
  updateProgress: (id: string, currentTime: number, duration: number) => void;
  getProgress: (id: string) => WatchProgress | undefined;
}

let saveTimeout: ReturnType<typeof setTimeout> | null = null;
let pendingSave: { id: string; currentTime: number; duration: number } | null = null;
let lastFetchTime = 0;
const STALE_MS = 30_000; // refetch only if >30s old

// Queue for saves that failed due to network errors — flushed on reconnect
const failedSaves = new Map<string, { currentTime: number; duration: number }>();

async function saveProgress(id: string, currentTime: number, duration: number) {
  try {
    await api.put(`/progress/${id}`, { currentTime, duration });
    // On success, remove from failed queue and attempt to flush others
    if (failedSaves.delete(id)) {
      flushFailedSaves();
    }
  } catch {
    // Network/server error — queue for retry on reconnect
    failedSaves.set(id, { currentTime, duration });
  }
}

async function flushFailedSaves() {
  for (const [id, data] of [...failedSaves]) {
    try {
      await api.put(`/progress/${id}`, data);
      failedSaves.delete(id);
    } catch {
      break; // Still offline — stop trying, leave the rest queued
    }
  }
}

export function flushPendingSave() {
  if (saveTimeout) clearTimeout(saveTimeout);
  if (pendingSave) {
    const { id, currentTime, duration } = pendingSave;
    pendingSave = null;
    saveTimeout = null;
    // Fire-and-forget on unload — use sendBeacon for reliability
    const payload = JSON.stringify({ currentTime, duration });
    navigator.sendBeacon?.(`/api/progress/${id}`, new Blob([payload], { type: 'application/json' }))
      || api.put(`/progress/${id}`, { currentTime, duration }).catch(() => {});
  }
}

// Flush on page unload so no progress is lost
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushPendingSave);
  // Flush queued failed saves when the browser goes back online
  window.addEventListener('online', flushFailedSaves);
}

export const useProgressStore = create<ProgressState>((set, get) => ({
  progress: {},
  progressLoaded: false,

  fetchProgress: async () => {
    const now = Date.now();
    if (get().progressLoaded && now - lastFetchTime < STALE_MS) return;
    try {
      const { data } = await api.get('/progress');
      lastFetchTime = Date.now();
      set({ progress: data, progressLoaded: true });
    } catch {
      set({ progressLoaded: true });
    }
  },

  updateProgress: (id: string, currentTime: number, duration: number) => {
    const ratio = duration > 0 ? currentTime / duration : 0;
    const completed = ratio > PROGRESS_COMPLETED;

    set(state => ({
      progress: {
        ...state.progress,
        [id]: {
          mediaId: id,
          currentTime,
          duration,
          completed,
          updatedAt: new Date().toISOString(),
        },
      },
    }));

    // Debounced save to server
    pendingSave = { id, currentTime, duration };
    if (saveTimeout) clearTimeout(saveTimeout);
    saveTimeout = setTimeout(() => {
      pendingSave = null;
      saveTimeout = null;
      saveProgress(id, currentTime, duration);
    }, 5000);
  },

  getProgress: (id: string) => {
    return get().progress[id];
  },
}));
