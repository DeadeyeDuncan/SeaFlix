import { useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import type { ContinueWatchingItem } from '../../stores/libraryStore';
import { TMDB_IMG } from '../../utils/constants';
import { formatTime } from '../../utils/time';


interface Props {
  items: ContinueWatchingItem[];
  title?: string;
  onRemove?: (id: string) => void;
}

function ContinueWatchingCard({ item, index, onRemove }: { item: ContinueWatchingItem; index: number; onRemove?: (id: string) => void }) {
  const [isHovered, setIsHovered] = useState(false);
  const navigate = useNavigate();

  const isEpisode = item.type === 'tvshow';
  const posterPath = isEpisode ? item.showPoster : item.tmdbData?.posterPath;
  const poster = posterPath ? `${TMDB_IMG}/w185${posterPath}` : null;
  // Higher-res than the on-screen 200px card image — this is also used as the
  // fullscreen player placeholder's thumbSrc, where w185 looks blocky stretched up.
  const posterThumbSrc = posterPath ? `${TMDB_IMG}/w500${posterPath}` : null;

  const displayTitle = isEpisode ? (item.showTitle || item.title) : item.title;
  const subtitle = isEpisode
    ? `S${item.seasonNumber}E${item.episodeNumber}${item.episodeTitle ? ` - ${item.episodeTitle}` : ''}`
    : null;

  const progressRatio = item.progress.duration > 0
    ? item.progress.currentTime / item.progress.duration
    : 0;

  const timeLeft = item.progress.duration - item.progress.currentTime;

  const handleClick = () => {
    navigate(`/play/${item.id}?resume=1`, { state: posterThumbSrc ? { thumbSrc: posterThumbSrc } : undefined });
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05, duration: 0.4 }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={handleClick}
      className="cw-card-wrap"
      style={{
        position: 'relative',
        flexShrink: 0,
        width: 200,
        cursor: 'pointer',
        zIndex: isHovered ? 10 : 1,
      }}
    >
      {/* No layoutId: the same title can appear in Continue Watching, Next Up,
          and the hero simultaneously, colliding on `play-${id}` and forcing
          Framer's shared-layout matcher to project layout across every
          candidate on each layout pass. Route morphs to PlayerPage are
          handled by useViewTransitionNavigate's native View Transition, not
          this cross-page framer morph. */}
      {/* Plain div + CSS transform instead of framer's `animate` prop: scale/lift
          on hover was a per-frame main-thread spring for every hovered card.
          transform/box-shadow are compositor-friendly and match MediaCard's
          hover pattern (MediaCard.tsx:86). */}
      <div
        style={{
          borderRadius: 'var(--radius-md)',
          overflow: 'hidden',
          boxShadow: isHovered ? 'var(--shadow-hover)' : 'var(--shadow-card)',
          transform: isHovered ? 'scale(1.2) translateY(-30px)' : 'none',
          transition: 'transform 0.3s ease-out, box-shadow 0.3s ease-out',
        }}
      >
        {/* Poster */}
        <div style={{
          width: '100%',
          aspectRatio: '2/3',
          position: 'relative',
          background: poster ? 'none' : 'var(--gradient-card-fallback)',
        }}>
          {poster ? (
            <img
              src={poster}
              alt={displayTitle}
              loading="lazy"
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
          ) : (
            <div style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '1rem',
              textAlign: 'center',
              fontSize: '0.9rem',
              fontWeight: 600,
              color: 'var(--text-secondary)',
            }}>
              {displayTitle}
            </div>
          )}

          {/* Progress bar overlay at bottom of poster — hidden for Next Up items */}
          {item.progress.duration > 0 && (
            <div style={{
              position: 'absolute',
              bottom: 0,
              left: 0,
              right: 0,
              height: 4,
              background: 'rgba(255,255,255,0.2)',
            }}>
              <div style={{
                width: `${Math.min(progressRatio * 100, 100)}%`,
                height: '100%',
                background: 'var(--accent)',
              }} />
            </div>
          )}
        </div>

        {/* Remove button on hover */}
        {onRemove && (
          <button
            onClick={e => { e.stopPropagation(); onRemove(item.id); }}
            style={{
              position: 'absolute',
              top: 6,
              right: 6,
              width: 24,
              height: 24,
              borderRadius: '50%',
              background: 'rgba(0,0,0,0.7)',
              border: '1px solid rgba(255,255,255,0.3)',
              color: 'white',
              fontSize: '0.8rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              opacity: isHovered ? 1 : 0,
              pointerEvents: isHovered ? 'auto' : 'none',
              transition: 'opacity 0.15s',
              zIndex: 20,
            }}
            title="Remove"
          >
            ✕
          </button>
        )}

        {/* Info overlay on hover */}
        <div
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            padding: '2rem 0.8rem 0.8rem',
            background: 'linear-gradient(transparent, rgba(0,0,0,0.95))',
            opacity: isHovered ? 1 : 0,
            transform: isHovered ? 'translateY(0)' : 'translateY(10px)',
            transition: 'opacity 0.2s, transform 0.2s',
            pointerEvents: isHovered ? 'auto' : 'none',
          }}
        >
          <div style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: '2px' }}>
            {displayTitle}
          </div>
          {subtitle && (
            <div style={{ fontSize: '0.7rem', color: 'var(--accent)', marginBottom: '2px' }}>
              {subtitle}
            </div>
          )}
          <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>
            {item.progress.duration > 0 ? `${formatTime(timeLeft)} remaining` : 'Up Next'}
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export default function ContinueWatchingRow({ items, title = 'Continue Watching', onRemove }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  if (items.length === 0) return null;

  const scrollTicking = useRef(false);
  const checkScroll = useCallback(() => {
    if (scrollTicking.current) return;
    scrollTicking.current = true;
    requestAnimationFrame(() => {
      scrollTicking.current = false;
      if (!scrollRef.current) return;
      const { scrollLeft, scrollWidth, clientWidth } = scrollRef.current;
      const left = scrollLeft > 10;
      const right = scrollLeft < scrollWidth - clientWidth - 10;
      setCanScrollLeft(prev => prev === left ? prev : left);
      setCanScrollRight(prev => prev === right ? prev : right);
    });
  }, []);

  const scroll = (direction: 'left' | 'right') => {
    if (!scrollRef.current) return;
    const scrollAmount = scrollRef.current.clientWidth * 0.8;
    scrollRef.current.scrollBy({
      left: direction === 'left' ? -scrollAmount : scrollAmount,
      behavior: 'smooth',
    });
    setTimeout(checkScroll, 400);
  };

  return (
    <div style={{ marginBottom: '2.5rem', position: 'relative' }}>
      <h2 style={{
        fontSize: '1.4rem',
        fontWeight: 700,
        marginBottom: '0.8rem',
        padding: '0 var(--row-padding)',
      }}>
        {title}
      </h2>

      <div style={{ position: 'relative', overflow: 'hidden' }}>
        {canScrollLeft && (
          <button
            className="scroll-arrow"
            onClick={() => scroll('left')}
            style={{
              position: 'absolute', left: 0, top: 0, bottom: 0, width: 60, zIndex: 20,
              background: 'transparent',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '2rem', opacity: 0.7, transition: 'opacity 0.2s',
            }}
            onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
            onMouseLeave={e => (e.currentTarget.style.opacity = '0.7')}
          >
            &#8249;
          </button>
        )}
        {canScrollRight && (
          <button
            className="scroll-arrow"
            onClick={() => scroll('right')}
            style={{
              position: 'absolute', right: 0, top: 0, bottom: 0, width: 60, zIndex: 20,
              background: 'transparent',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '2rem', opacity: 0.7, transition: 'opacity 0.2s',
            }}
            onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
            onMouseLeave={e => (e.currentTarget.style.opacity = '0.7')}
          >
            &#8250;
          </button>
        )}

        <div
          ref={scrollRef}
          onScroll={checkScroll}
          className="hide-scrollbar"
          style={{
            display: 'flex', gap: '10px', overflowX: 'auto',
            paddingLeft: 'var(--row-padding)', paddingRight: '60px', paddingTop: '20px', paddingBottom: '40px', scrollSnapType: 'x proximity',
          }}
        >
          {items.map((item, i) => (
            <ContinueWatchingCard key={item.id} item={item} index={i} onRemove={onRemove} />
          ))}
        </div>
      </div>
    </div>
  );
}
