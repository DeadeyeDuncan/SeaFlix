import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useImageCycle } from '../hooks/useImageCycle';
import { TMDB_IMG } from '../utils/constants';

interface Props {
  /** TMDB file_paths, e.g. ['/abc.jpg', ...]. Element 0 is the primary. */
  paths: string[];
  size: string;              // 'w185' (posters) | 'w1280' (backdrops)
  alt: string;
  /** Hero Ken-Burns zoom on the active image. */
  kenBurns?: boolean;
  style?: CSSProperties;
}

// A card rotating through more than a handful of images buys no visible
// variety but keeps decoding/painting images forever — cap the cycled set.
const MAX_CYCLED_IMAGES = 3;

/**
 * Cross-fades through a title's image set. Drops images that fail to load.
 * Only cycles while its container is on-screen (IntersectionObserver); the
 * underlying timer is fully paused/torn down off-screen so idle cards cost
 * nothing.
 */
export default function CyclingImage({ paths, size, alt, kenBurns, style }: Props) {
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [isVisible, setIsVisible] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      // No IO support: fail open so cycling still works.
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setIsVisible(entry.isIntersecting),
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const usable = paths.filter((p) => !failed.has(p)).slice(0, MAX_CYCLED_IMAGES);
  const list = usable.length > 0 ? usable : paths.slice(0, MAX_CYCLED_IMAGES);
  const current = useImageCycle(list, 7000, !isVisible);
  const src = `${TMDB_IMG}/${size}${current}`;

  // Preload the next image in rotation so the crossfade doesn't stall on a
  // network fetch when the timer swaps `current`. Keyed on a joined string
  // (not the `list` array reference, which is new every render) so this only
  // re-runs when the actual path set or current image changes.
  const listKey = list.join('|');
  useEffect(() => {
    if (!isVisible || list.length < 2) return;
    const currentIdx = list.indexOf(current);
    const nextIdx = currentIdx === -1 ? 0 : (currentIdx + 1) % list.length;
    const nextPath = list[nextIdx];
    if (!nextPath || nextPath === current) return;
    const preload = new Image();
    preload.src = `${TMDB_IMG}/${size}${nextPath}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVisible, listKey, current, size]);

  return (
    <div ref={containerRef} style={{ position: 'absolute', inset: 0 }}>
      <AnimatePresence initial={false}>
        <motion.img
          key={current}
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          initial={{ opacity: 0, ...(kenBurns ? { scale: 1.1 } : {}) }}
          animate={{ opacity: 1, ...(kenBurns ? { scale: 1 } : {}) }}
          exit={{ opacity: 0 }}
          transition={{
            opacity: { duration: 0.6 },
            ...(kenBurns ? { scale: { duration: 10, ease: 'easeOut' } } : {}),
          }}
          onError={() => setFailed((prev) => new Set(prev).add(current))}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            ...style,
          }}
        />
      </AnimatePresence>
    </div>
  );
}
