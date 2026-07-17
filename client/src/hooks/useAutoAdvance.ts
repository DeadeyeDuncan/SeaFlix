import { useState, useRef, useEffect, useCallback } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import type { Episode } from '../stores/libraryStore';

interface UseAutoAdvanceOptions {
  nextEpisode: Episode | null;
  navigate: NavigateFunction;
}

/**
 * Owns the end-of-video overlay + auto-advance countdown. When the video ends,
 * `handleVideoEnded()` shows the overlay and (if a next episode exists) starts a
 * 15s countdown that navigates to it. The countdown interval is cleared on
 * navigate, cancel, and unmount.
 *
 * Extracted from PlayerPage: two state vars + an interval ref + three handlers
 * that only ever touch each other. Note: showing the controls bar on video-end
 * is NOT done here (that belongs to the idle-controls concern) — the caller does
 * it in the video onEnded handler.
 */
export function useAutoAdvance({ nextEpisode, navigate }: UseAutoAdvanceOptions) {
  const [showEndOverlay, setShowEndOverlay] = useState(false);
  const [nextCountdown, setNextCountdown] = useState(15);
  const nextCountdownRef = useRef<ReturnType<typeof setInterval>>();

  const playNextEpisode = useCallback(() => {
    if (!nextEpisode) return;
    if (nextCountdownRef.current) clearInterval(nextCountdownRef.current);
    setShowEndOverlay(false);
    navigate(`/play/${nextEpisode.id}`, { replace: true });
  }, [nextEpisode, navigate]);

  const returnToMenu = useCallback(() => {
    if (nextCountdownRef.current) clearInterval(nextCountdownRef.current);
    setShowEndOverlay(false);
    navigate('/');
  }, [navigate]);

  const handleVideoEnded = useCallback(() => {
    setShowEndOverlay(true);
    if (nextEpisode) {
      setNextCountdown(15);
      if (nextCountdownRef.current) clearInterval(nextCountdownRef.current);
      nextCountdownRef.current = setInterval(() => {
        setNextCountdown((prev) => {
          if (prev <= 1) {
            clearInterval(nextCountdownRef.current!);
            playNextEpisode();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
  }, [nextEpisode, playNextEpisode]);

  /** Cancel the auto-advance countdown without leaving the overlay. */
  const cancelCountdown = useCallback(() => {
    if (nextCountdownRef.current) clearInterval(nextCountdownRef.current);
    setNextCountdown(0);
  }, []);

  useEffect(() => () => {
    if (nextCountdownRef.current) clearInterval(nextCountdownRef.current);
  }, []);

  return {
    showEndOverlay,
    setShowEndOverlay,
    nextCountdown,
    handleVideoEnded,
    playNextEpisode,
    returnToMenu,
    cancelCountdown,
  };
}
