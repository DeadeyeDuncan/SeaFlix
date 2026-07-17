import { useState, useRef, useEffect, useCallback } from 'react';

/**
 * Owns the auto-hiding player controls bar. `resetIdle()` shows the controls
 * and restarts a 3s timer that hides them again only while playing.
 *
 * Extracted from PlayerPage so the idle-timer concern (one state + one ref +
 * one timer) lives in one place. The timer is cleared on unmount.
 */
export function useIdleControls(isPlaying: boolean) {
  const [showControls, setShowControls] = useState(true);
  const idleTimer = useRef<ReturnType<typeof setTimeout>>();

  const resetIdle = useCallback(() => {
    setShowControls(true);
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => {
      if (isPlaying) setShowControls(false);
    }, 3000);
  }, [isPlaying]);

  useEffect(() => () => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
  }, []);

  return { showControls, setShowControls, resetIdle };
}
