import { useEffect, useRef, useState, useCallback } from 'react';

interface Cue {
  start: number;
  end: number;
  text: string;
}

interface UseSubtitleRendererOptions {
  mediaId: string | undefined;
  trackIndex: number; // -1 = off
  enabled: boolean;   // true when custom renderer is needed (transcoded streams)
  videoRef: React.RefObject<HTMLVideoElement>;
  transcodeOffsetRef: React.MutableRefObject<number>;
}

/**
 * Parse a VTT timestamp into seconds.
 * Handles both HH:MM:SS.mmm and MM:SS.mmm formats.
 */
function parseTimestamp(s: string): number {
  const parts = s.split(':');
  if (parts.length === 3) {
    const [h, m, rest] = parts;
    const [sec, ms] = rest.split(/[.,]/);
    return +h * 3600 + +m * 60 + +sec + +(ms || '0') / 1000;
  }
  if (parts.length === 2) {
    const [m, rest] = parts;
    const [sec, ms] = rest.split(/[.,]/);
    return +m * 60 + +sec + +(ms || '0') / 1000;
  }
  return 0;
}

/**
 * Parse VTT text into an array of cues.
 */
function parseVtt(vtt: string): Cue[] {
  const cues: Cue[] = [];
  const blocks = vtt.split(/\n\n+/);
  for (const block of blocks) {
    const match = block.match(/([\d:.]+)\s*-->\s*([\d:.]+)/);
    if (!match) continue;
    const start = parseTimestamp(match[1]);
    const end = parseTimestamp(match[2]);
    const lines = block.split('\n');
    const timeIdx = lines.findIndex(l => l.includes('-->'));
    const text = lines.slice(timeIdx + 1).join('\n').trim();
    if (text) cues.push({ start, end, text });
  }
  return cues;
}

/**
 * Custom subtitle renderer for transcoded streams where native <track> elements don't work.
 * Uses requestAnimationFrame for accurate timing relative to transcodeOffset + video.currentTime.
 */
export function useSubtitleRenderer({
  mediaId,
  trackIndex,
  enabled,
  videoRef,
  transcodeOffsetRef,
}: UseSubtitleRendererOptions) {
  const [activeText, setActiveText] = useState('');
  const cuesRef = useRef<Cue[]>([]);
  const rafRef = useRef<number>();
  const activeTextRef = useRef('');

  // Fetch and parse VTT when track changes
  useEffect(() => {
    cuesRef.current = [];
    setActiveText('');
    activeTextRef.current = '';

    if (trackIndex < 0 || !mediaId || !enabled) return;

    let cancelled = false;
    fetch(`/api/subtitles/${mediaId}/${trackIndex}`)
      .then(r => r.text())
      .then(vtt => {
        if (cancelled) return;
        cuesRef.current = parseVtt(vtt);
      })
      .catch(() => {});

    return () => { cancelled = true; };
  }, [trackIndex, mediaId, enabled]);

  // Clear text when stream source changes (handled externally via reset callback)
  const reset = useCallback(() => {
    setActiveText('');
    activeTextRef.current = '';
  }, []);

  // Tick loop using requestAnimationFrame
  useEffect(() => {
    if (!enabled || trackIndex < 0) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    const tick = () => {
      const video = videoRef.current;
      const cues = cuesRef.current;

      if (!video || video.readyState < 1 || cues.length === 0) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      // Absolute playback time = transcode start offset + video element time
      const absoluteTime = transcodeOffsetRef.current + video.currentTime;

      // Linear scan — cues are typically <2000 entries, handles overlaps correctly
      let found = '';
      for (let i = 0; i < cues.length; i++) {
        const cue = cues[i];
        if (absoluteTime >= cue.start && absoluteTime <= cue.end) {
          found = cue.text;
          break;
        }
        // Early exit: cues are sorted by start time
        if (cue.start > absoluteTime + 1) break;
      }

      // Only update state when the text actually changes (avoid re-renders)
      if (found !== activeTextRef.current) {
        activeTextRef.current = found;
        setActiveText(found);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [enabled, trackIndex, videoRef, transcodeOffsetRef]);

  return { activeText, reset };
}
