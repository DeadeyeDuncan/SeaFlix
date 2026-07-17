import { useEffect, useRef, useState } from 'react';

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Returns the currently-displayed TMDB file_path from `paths`, rotating on a
 * timer. Rotates only when there are 2+ paths and reduced-motion is off.
 * Each instance gets a randomized period (jitter) and initial offset so many
 * cards don't flip in unison. Pauses while the tab is hidden, and while
 * `paused` is true (e.g. the card is scrolled off-screen) — the timer itself
 * is torn down rather than merely skipping the swap, so off-screen cards
 * don't burn timer callbacks at all.
 */
export function useImageCycle(paths: string[], intervalMs = 7000, paused = false): string {
  const [index, setIndex] = useState(0);
  // 0.85–1.15x period jitter, fixed per hook instance
  const jitter = useRef(0.85 + Math.random() * 0.3);

  // Reset to the primary whenever the set changes (length is a cheap proxy)
  useEffect(() => { setIndex(0); }, [paths.length]);

  useEffect(() => {
    if (paths.length < 2 || paused || prefersReducedMotion()) return;
    const period = intervalMs * jitter.current;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (document.visibilityState === 'visible') {
        setIndex((i) => (i + 1) % paths.length);
      }
      timer = setTimeout(tick, period);
    };
    // staggered first fire so a grid of cards desyncs
    timer = setTimeout(tick, period * Math.random());
    return () => clearTimeout(timer);
  }, [paths.length, intervalMs, paused]);

  return paths[index] ?? paths[0] ?? '';
}
