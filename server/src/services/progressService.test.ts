import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

// vi.mock is hoisted — all factories must be self-contained with no external vars
vi.mock('../config.js', () => ({
  config: { dataDir: '/nonexistent/test-progress-dir' },
}));

vi.mock('../utils/atomicWrite.js', () => ({
  atomicWriteSync: vi.fn(),
  atomicWriteAsync: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../utils/versionedData.js', () => ({
  loadVersioned: vi.fn().mockReturnValue({}),
  toVersionedJSON: vi.fn((_data: any, _version: number) => '{}'),
}));

import { progressService, flushProgress } from './progressService.js';
import { atomicWriteSync, atomicWriteAsync } from '../utils/atomicWrite.js';
import { PROGRESS_STARTED, PROGRESS_COMPLETED } from '../utils/progressConstants.js';

describe('progressService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Clean up progress from previous tests (delete() triggers scheduleSave internally)
    for (const id of Object.keys(progressService.getAll())) {
      progressService.delete(id);
    }
    // flushProgress() properly resets saveTimer=null; vi.clearAllTimers() alone
    // doesn't update the module-level variable so subsequent flushProgress() calls
    // would still see a truthy (stale) ID and write unexpectedly.
    flushProgress();
    // Reset call counts AFTER draining so tests start from a clean slate
    vi.mocked(atomicWriteSync).mockClear();
    vi.mocked(atomicWriteAsync).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ── update / get ─────────────────────────────────────────────────────────────

  describe('update', () => {
    it('stores progress in memory immediately', () => {
      progressService.update('media-1', 30, 100);
      const p = progressService.get('media-1');
      expect(p?.currentTime).toBe(30);
      expect(p?.duration).toBe(100);
    });

    it('marks as started when ratio exceeds PROGRESS_STARTED threshold', () => {
      // just above 2%
      progressService.update('media-1', PROGRESS_STARTED * 100 + 1, 100);
      expect(progressService.get('media-1')?.completed).toBe(false);
    });

    it('marks as completed when ratio exceeds PROGRESS_COMPLETED threshold', () => {
      // just above 90%
      progressService.update('media-1', PROGRESS_COMPLETED * 100 + 1, 100);
      expect(progressService.get('media-1')?.completed).toBe(true);
    });

    it('does not mark as completed below the threshold', () => {
      progressService.update('media-1', PROGRESS_COMPLETED * 100 - 1, 100);
      expect(progressService.get('media-1')?.completed).toBe(false);
    });

    it('updates an existing entry with the latest values', () => {
      progressService.update('media-1', 10, 100);
      progressService.update('media-1', 50, 100);
      expect(progressService.get('media-1')?.currentTime).toBe(50);
    });

    it('schedules a debounced disk write (not immediate)', () => {
      progressService.update('media-1', 10, 100);
      expect(vi.mocked(atomicWriteAsync)).not.toHaveBeenCalled();
    });

    it('writes to disk after the debounce delay', async () => {
      progressService.update('media-1', 10, 100);
      await vi.runAllTimersAsync();
      expect(vi.mocked(atomicWriteAsync)).toHaveBeenCalledOnce();
    });

    it('coalesces rapid updates into a single write', async () => {
      progressService.update('media-1', 10, 100);
      progressService.update('media-1', 20, 100);
      progressService.update('media-1', 30, 100);
      await vi.runAllTimersAsync();
      expect(vi.mocked(atomicWriteAsync)).toHaveBeenCalledOnce();
    });
  });

  // ── getAll ────────────────────────────────────────────────────────────────────

  describe('getAll', () => {
    it('returns all stored progress entries', () => {
      progressService.update('a', 10, 100);
      progressService.update('b', 20, 200);
      const all = progressService.getAll();
      expect(Object.keys(all)).toHaveLength(2);
    });
  });

  // ── delete ────────────────────────────────────────────────────────────────────

  describe('delete', () => {
    it('removes an entry and returns true', () => {
      progressService.update('media-1', 10, 100);
      expect(progressService.delete('media-1')).toBe(true);
      expect(progressService.get('media-1')).toBeUndefined();
    });

    it('returns false for unknown id', () => {
      expect(progressService.delete('does-not-exist')).toBe(false);
    });
  });

  // ── getContinueWatching ───────────────────────────────────────────────────────

  describe('getContinueWatching', () => {
    it('includes items between PROGRESS_STARTED and PROGRESS_COMPLETED', () => {
      progressService.update('in-progress', 50, 100); // 50%
      const cw = progressService.getContinueWatching();
      expect(cw.map(p => p.mediaId)).toContain('in-progress');
    });

    it('excludes items below PROGRESS_STARTED (not yet started)', () => {
      progressService.update('unwatched', PROGRESS_STARTED * 100 - 1, 100);
      const cw = progressService.getContinueWatching();
      expect(cw.map(p => p.mediaId)).not.toContain('unwatched');
    });

    it('excludes completed items', () => {
      progressService.update('done', PROGRESS_COMPLETED * 100 + 1, 100);
      const cw = progressService.getContinueWatching();
      expect(cw.map(p => p.mediaId)).not.toContain('done');
    });

    it('sorts by most recently updated first', () => {
      progressService.update('first', 50, 100);
      vi.advanceTimersByTime(10);
      progressService.update('second', 50, 100);
      const cw = progressService.getContinueWatching();
      expect(cw[0].mediaId).toBe('second');
    });
  });

  // ── flushProgress ─────────────────────────────────────────────────────────────

  describe('flushProgress', () => {
    it('writes synchronously when a debounced save is pending', () => {
      progressService.update('media-1', 10, 100);
      // Timer is pending — flush before it fires
      flushProgress();
      expect(vi.mocked(atomicWriteSync)).toHaveBeenCalledOnce();
    });

    it('cancels the pending debounce timer so async write does not also fire', async () => {
      progressService.update('media-1', 10, 100);
      flushProgress();
      vi.mocked(atomicWriteAsync).mockClear();
      vi.mocked(atomicWriteSync).mockClear();
      await vi.runAllTimersAsync();
      // Timer was cancelled, so no additional writes should occur
      expect(vi.mocked(atomicWriteAsync)).not.toHaveBeenCalled();
    });

    it('does nothing when no save is pending', () => {
      flushProgress(); // nothing pending
      expect(vi.mocked(atomicWriteSync)).not.toHaveBeenCalled();
    });
  });
});
