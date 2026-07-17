import { memo, useRef, useState, useCallback, type MouseEvent as ReactMouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Movie, TvShow } from '../../stores/libraryStore';
import PlaceholderPoster from './PlaceholderPoster';
import CyclingImage from '../CyclingImage';
import { motion } from 'framer-motion';

interface Props {
  item: Movie | TvShow;
  index?: number;
  onDismiss?: (id: string) => void;
}

export default memo(function MediaCard({ item, index = 0, onDismiss }: Props) {
  const [isHovered, setIsHovered] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const isMovie = 'type' in item && item.type === 'movie';
  const posterPaths = item.tmdbData?.images?.posters
    ?? (item.tmdbData?.posterPath ? [item.tmdbData.posterPath] : []);
  const hasPoster = posterPaths.length > 0;

  const handleClick = useCallback(() => {
    navigate(isMovie ? `/movie/${item.id}` : `/show/${item.id}`);
  }, [navigate, isMovie, item.id]);

  const rafId = useRef(0);
  const handleMouseMove = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;
    // Throttle to one update per animation frame
    if (rafId.current) return;
    const clientX = e.clientX, clientY = e.clientY;
    const target = e.currentTarget;
    rafId.current = requestAnimationFrame(() => {
      rafId.current = 0;
      if (!cardRef.current) return;
      const rect = target.getBoundingClientRect();
      const x = (clientX - rect.left) / rect.width - 0.5;
      const y = (clientY - rect.top) / rect.height - 0.5;
      cardRef.current.style.transform = `scale(1.08) rotateX(${-y * 8}deg) rotateY(${x * 8}deg)`;
    });
  }, []);

  const handleMouseEnter = useCallback(() => {
    setIsHovered(true);
    if (cardRef.current) {
      cardRef.current.style.transform = 'scale(1.08)';
    }
  }, []);

  const handleMouseLeave = useCallback(() => {
    setIsHovered(false);
    if (cardRef.current) {
      cardRef.current.style.transform = 'scale(1) rotateX(0) rotateY(0)';
    }
  }, []);

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onMouseMove={handleMouseMove}
      onClick={handleClick}
      role="link"
      aria-label={item.title}
      className="media-card-wrap"
      style={{
        position: 'relative',
        flexShrink: 0,
        width: 200,
        cursor: 'pointer',
        zIndex: isHovered ? 10 : 1,
        perspective: '800px',
        opacity: 0,
        animation: `card-fade-in 0.4s ease ${index * 0.05}s forwards`,
      }}
    >
      <div
        ref={cardRef}
        style={{
          borderRadius: 'var(--radius-md)',
          overflow: 'hidden',
          border: isHovered ? '1px solid rgba(255,255,255,0.12)' : '1px solid transparent',
          boxShadow: isHovered ? 'var(--shadow-3d-hover)' : 'var(--shadow-card)',
          transition: 'transform 0.2s ease-out, box-shadow 0.3s ease, border-color 0.3s ease',
          willChange: isHovered ? 'transform' : 'auto',
        }}
      >
        {/* Poster */}
        {/*
          No layoutId here: the same item can render in multiple rows on one
          page (e.g. HomePage's "Recently Added" + a genre row), which made
          this id collide across cards. Framer's shared-layout matcher would
          then have multiple candidate elements per id and run layout
          projection over all of them on every layout pass (route change, hero
          rotation, hover reflow) — real jank for a cross-page morph that
          route navigation no longer needs (see useViewTransitionNavigate,
          which drives the actual home->detail morph via native View
          Transitions). ShowDetailPage's own poster keeps its layoutId since
          it's the destination anchor, not a source-side duplicate.
        */}
        <motion.div
          style={{
            width: '100%',
            aspectRatio: '2/3',
            background: hasPoster ? 'none' : `linear-gradient(135deg, #111827, #0a1628)`,
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          {hasPoster ? (
            <CyclingImage paths={posterPaths} size="w185" alt={item.title} />
          ) : (
            <PlaceholderPoster title={item.title} />
          )}
        </motion.div>

        {/* Dismiss button on hover */}
        {onDismiss && (
          <button
            onClick={e => { e.stopPropagation(); onDismiss(item.id); }}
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
            title="Hide"
          >
            ✕
          </button>
        )}

        {/* Hover info overlay */}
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
          <div style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: '4px' }}>
            {item.title}
          </div>
          {item.tmdbData?.genres && (
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
              {item.tmdbData.genres.slice(0, 3).join(' \u2022 ')}
            </div>
          )}
          {'seasons' in item && (
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
              {item.seasons.length} Season{item.seasons.length !== 1 ? 's' : ''}
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
