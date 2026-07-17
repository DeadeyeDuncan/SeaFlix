import path from 'path';
import { config } from '../config.js';
import type { WatchProgress } from '../types/library.js';
import { atomicWriteSync, atomicWriteAsync } from '../utils/atomicWrite.js';
import { PROGRESS_STARTED, PROGRESS_COMPLETED } from '../utils/progressConstants.js';
import { loadVersioned, toVersionedJSON } from '../utils/versionedData.js';

const PROGRESS_FILE = path.join(config.dataDir, 'progress.json');
const PROGRESS_VERSION = 1;

type ProgressData = Record<string, WatchProgress>;

let progressData: ProgressData = {};
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function load() {
  progressData = loadVersioned<ProgressData>({
    filePath: PROGRESS_FILE,
    currentVersion: PROGRESS_VERSION,
    defaultValue: {},
    // migrations: { 0: (data) => data }  — v0→v1 is identical structure, just adds wrapper
  });
}

async function save() {
  try {
    await atomicWriteAsync(PROGRESS_FILE, toVersionedJSON(progressData, PROGRESS_VERSION));
  } catch (err) {
    console.error('Failed to save progress:', err);
  }
}

/** Debounced save — coalesces rapid updates into a single disk write */
function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    save();
  }, 2000);
}

/** Flush any pending save immediately (for shutdown) */
export function flushProgress() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    // Use sync write on shutdown since the process is exiting
    try {
      atomicWriteSync(PROGRESS_FILE, toVersionedJSON(progressData, PROGRESS_VERSION));
    } catch (err) {
      console.error('Failed to flush progress on shutdown:', err);
    }
  }
}

// Load on import
load();

export const progressService = {
  getAll(): Record<string, WatchProgress> {
    return progressData;
  },

  get(mediaId: string): WatchProgress | undefined {
    return progressData[mediaId];
  },

  update(mediaId: string, currentTime: number, duration: number): WatchProgress {
    const ratio = duration > 0 ? currentTime / duration : 0;
    const completed = ratio > PROGRESS_COMPLETED;

    const progress: WatchProgress = {
      mediaId,
      currentTime,
      duration,
      completed,
      updatedAt: new Date().toISOString(),
    };

    progressData[mediaId] = progress;
    scheduleSave();
    return progress;
  },

  getContinueWatching(): WatchProgress[] {
    return Object.values(progressData)
      .filter(p => {
        const ratio = p.duration > 0 ? p.currentTime / p.duration : 0;
        return ratio > PROGRESS_STARTED && ratio < PROGRESS_COMPLETED;
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  },

  delete(mediaId: string): boolean {
    if (mediaId in progressData) {
      delete progressData[mediaId];
      scheduleSave();
      return true;
    }
    return false;
  },

  getRecentlyCompleted(): WatchProgress[] {
    return Object.values(progressData)
      .filter(p => p.completed)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 20);
  },
};
