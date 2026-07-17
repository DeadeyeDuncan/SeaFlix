import { describe, it, expect } from 'vitest';
import { shouldCountAsNewPlay, PLAY_DEDUP_MS } from './metricsService.js';

describe('shouldCountAsNewPlay (play-count de-duplication)', () => {
  const now = 1_000_000_000;

  it('counts the first-ever access as a new play', () => {
    expect(shouldCountAsNewPlay(null, now)).toBe(true);
  });

  it('does NOT count a repeat access inside the same-viewing window', () => {
    // e.g. a transcode seek 10s after the last request — same viewing.
    expect(shouldCountAsNewPlay(now - 10_000, now)).toBe(false);
  });

  it('does NOT count an immediate repeat (encoder fallback relaunch)', () => {
    expect(shouldCountAsNewPlay(now - 50, now)).toBe(false);
  });

  it('counts a new play once the gap exceeds the window', () => {
    expect(shouldCountAsNewPlay(now - (PLAY_DEDUP_MS + 1), now)).toBe(true);
  });

  it('treats exactly the window boundary as still the same viewing', () => {
    expect(shouldCountAsNewPlay(now - PLAY_DEDUP_MS, now)).toBe(false);
  });

  it('respects a custom window', () => {
    expect(shouldCountAsNewPlay(now - 2000, now, 1000)).toBe(true);
    expect(shouldCountAsNewPlay(now - 500, now, 1000)).toBe(false);
  });
});
