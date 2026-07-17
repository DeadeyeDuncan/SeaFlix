import { useState, useRef, useCallback, useEffect } from 'react';
import api from '../api/client';

interface UseSkipIntroOptions {
  /** The parent show's ID (for TV episodes). Null/undefined for movies. */
  showId?: string | null;
  /** The current playback time in seconds. */
  currentTime: number;
}

export function useSkipIntro({ showId, currentTime }: UseSkipIntroOptions) {
  const [showSkipIntroToast, setShowSkipIntroToast] = useState(false);
  const [showSkipIntroBtn, setShowSkipIntroBtn] = useState(true);
  const [introDuration, setIntroDuration] = useState(0);
  const skipIntroBtnTimer = useRef<ReturnType<typeof setTimeout>>();
  const skipIntroTimerStarted = useRef(false);

  // Fetch skip intro config for the show
  useEffect(() => {
    if (!showId) return;
    api.get(`/library/skip-intro/${showId}`)
      .then(r => {
        const dur = r.data?.introDuration || 0;
        setIntroDuration(dur);
      })
      .catch(() => {});
  }, [showId]);

  // Determine the effective skip duration: use configured value, or fall back to 90s default
  const effectiveDuration = introDuration > 0 ? introDuration : 90;

  // If introDuration is configured and currentTime has passed it, hide the button
  useEffect(() => {
    if (introDuration > 0 && currentTime >= introDuration) {
      setShowSkipIntroBtn(false);
    }
  }, [introDuration, currentTime]);

  // Auto-hide the Skip Intro button 15s after it first appears (currentTime > 5)
  useEffect(() => {
    if (showSkipIntroBtn && currentTime > 5 && !skipIntroTimerStarted.current) {
      skipIntroTimerStarted.current = true;
      skipIntroBtnTimer.current = setTimeout(() => setShowSkipIntroBtn(false), 15000);
    }
  }, [showSkipIntroBtn, currentTime]);

  /** Trigger the "Skipped intro" toast for 2 seconds. */
  const triggerSkipIntroToast = useCallback(() => {
    setShowSkipIntroToast(true);
    setTimeout(() => setShowSkipIntroToast(false), 2000);
  }, []);

  /** Cleanup function -- call in the component's cleanup useEffect. */
  const cleanupSkipIntroTimer = useCallback(() => {
    if (skipIntroBtnTimer.current) clearTimeout(skipIntroBtnTimer.current);
  }, []);

  /** The time to skip to (for use with videoRef.currentTime). */
  const skipToTime = introDuration > 0 ? introDuration : null;

  /** Skip intro function -- seeks video to the intro end time. */
  const skipIntro = useCallback(() => {
    triggerSkipIntroToast();
    setShowSkipIntroBtn(false);
  }, [triggerSkipIntroToast]);

  return {
    showSkipIntroToast,
    showSkipIntroBtn,
    triggerSkipIntroToast,
    cleanupSkipIntroTimer,
    skipToTime,
    skipIntro,
    introDuration: effectiveDuration,
  };
}
