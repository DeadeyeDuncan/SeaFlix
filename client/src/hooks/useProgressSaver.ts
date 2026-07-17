import { useEffect, useCallback } from 'react';
import { flushPendingSave } from '../stores/progressStore';

interface UseProgressSaverOptions {
  mediaId: string | undefined;
  videoRef: React.RefObject<HTMLVideoElement>;
  /** Fallback duration when neither ffprobe nor the element reports one. */
  duration: number;
  /** Real duration for transcoded streams (element duration is unreliable there). */
  ffprobeDurationRef: React.MutableRefObject<number | null>;
  /** Seek offset for transcoded streams — added to element currentTime. */
  transcodeOffsetRef: React.MutableRefObject<number>;
  updateProgress: (mediaId: string, currentTime: number, duration: number) => void;
}

/**
 * Owns watch-progress persistence: a 5s interval while playing, an immediate
 * save on tab/window hide, and a final save on unmount. Returns
 * `saveProgressNow` for callers that need to flush on demand (e.g. onPause).
 *
 * Extracted from PlayerPage — three effects + a callback that all do the same
 * "where are we now" computation against the video element and transcode refs.
 */
export function useProgressSaver({
  mediaId,
  videoRef,
  duration,
  ffprobeDurationRef,
  transcodeOffsetRef,
  updateProgress,
}: UseProgressSaverOptions) {
  const saveProgressNow = useCallback(() => {
    if (!mediaId || !videoRef.current) return;
    const actualTime = transcodeOffsetRef.current + videoRef.current.currentTime;
    const dur = ffprobeDurationRef.current
      || (isFinite(videoRef.current.duration) ? videoRef.current.duration : duration);
    if (dur > 0) updateProgress(mediaId, actualTime, dur);
    flushPendingSave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaId, duration, updateProgress]);

  // Periodic save while playing.
  useEffect(() => {
    if (!mediaId) return;
    const interval = setInterval(() => {
      if (videoRef.current && !videoRef.current.paused) {
        const actualTime = transcodeOffsetRef.current + videoRef.current.currentTime;
        const dur = ffprobeDurationRef.current
          || (isFinite(videoRef.current.duration) ? videoRef.current.duration : duration);
        updateProgress(mediaId, actualTime, dur);
      }
    }, 5000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaId]);

  // Save on tab/window hide, and a final flush on unmount.
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') saveProgressNow();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      saveProgressNow();
    };
  }, [saveProgressNow]);

  return saveProgressNow;
}
