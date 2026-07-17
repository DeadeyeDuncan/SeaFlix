import { useState, useRef, useCallback } from 'react';

interface UseSeekPreviewOptions {
  duration: number;
  canPlayInBrowser: boolean;
}

export function useSeekPreview({ duration, canPlayInBrowser }: UseSeekPreviewOptions) {
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverX, setHoverX] = useState(0);

  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewPendingTime = useRef<number | null>(null);
  const previewSeeking = useRef(false);

  /** Call on seek-bar mousemove to update hover preview position and generate thumbnail. */
  const handleSeekBarHover = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const time = ratio * duration;
    setHoverTime(time);
    setHoverX(e.clientX - rect.left);

    // Generate preview thumbnail for native playable files
    if (canPlayInBrowser && previewVideoRef.current) {
      const pv = previewVideoRef.current;
      if (previewSeeking.current) {
        previewPendingTime.current = time;
      } else {
        previewSeeking.current = true;
        pv.currentTime = time;
      }
    }
  }, [duration, canPlayInBrowser]);

  /** Call from the hidden preview video's onSeeked handler. */
  const capturePreviewFrame = useCallback(() => {
    const pv = previewVideoRef.current;
    const canvas = previewCanvasRef.current;
    if (!pv || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = 192;
    canvas.height = 108;
    ctx.drawImage(pv, 0, 0, 192, 108);
    setPreviewImage(canvas.toDataURL('image/jpeg', 0.6));
    previewSeeking.current = false;
    // If another seek was queued while we were seeking, do it now
    if (previewPendingTime.current !== null) {
      const next = previewPendingTime.current;
      previewPendingTime.current = null;
      previewSeeking.current = true;
      pv.currentTime = next;
    }
  }, []);

  /** Call on seek-bar mouseleave to dismiss the preview. */
  const clearPreview = useCallback(() => {
    setHoverTime(null);
    setPreviewImage(null);
  }, []);

  return {
    previewImage,
    hoverTime,
    setHoverTime,
    hoverX,
    setHoverX,
    previewVideoRef,
    previewCanvasRef,
    handleSeekBarHover,
    capturePreviewFrame,
    clearPreview,
  };
}
