import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import type { Movie, TvShow } from '../../stores/libraryStore';
import CyclingImage from '../CyclingImage';
import { TMDB_IMG } from '../../utils/constants';

interface Props {
  item: Movie | TvShow;
}

export default function HeroCard({ item }: Props) {
  const navigate = useNavigate();
  const isMovie = 'type' in item && item.type === 'movie';
  const backdropPaths = item.tmdbData?.images?.backdrops
    ?? (item.tmdbData?.backdropPath ? [item.tmdbData.backdropPath] : []);
  const hasBackdrop = backdropPaths.length > 0;

  const handlePlay = () => {
    if (isMovie) {
      const movie = item as Movie;
      if (movie.canPlayInBrowser) {
        navigate(`/play/${movie.id}`, { state: hasBackdrop ? { thumbSrc: `${TMDB_IMG}/w1280${backdropPaths[0]}` } : undefined });
      } else {
        navigate(`/movie/${movie.id}`);
      }
    } else {
      navigate(`/show/${item.id}`);
    }
  };

  const handleInfo = () => {
    if (isMovie) {
      navigate(`/movie/${item.id}`);
    } else {
      navigate(`/show/${item.id}`);
    }
  };

  return (
    <div className="hero-card" style={{
      position: 'relative',
      width: '100%',
      height: '80vh',
      minHeight: 'min(500px, 70vh)',
      maxHeight: 800,
      marginRight: 60,
    }}>
      {/* Backdrop image with soft feathered edges */}
      {/* No layoutId: if this movie also appears in ContinueWatchingRow while
          its hero is showing, both instances would share the id and collide
          (see MediaCard.tsx's poster-${id} comment for the full explanation).
          Route morphs are handled by useViewTransitionNavigate instead. */}
      <motion.div
        className="hero-backdrop"
        style={{
          position: 'absolute',
          inset: 0,
          WebkitMaskImage: 'linear-gradient(to bottom, black 70%, transparent 100%), linear-gradient(to right, black 82%, transparent 98%)',
          maskImage: 'linear-gradient(to bottom, black 70%, transparent 100%), linear-gradient(to right, black 82%, transparent 98%)',
          WebkitMaskComposite: 'destination-in',
          maskComposite: 'intersect',
        }}
      >
        {hasBackdrop ? (
          <CyclingImage paths={backdropPaths} size="w1280" alt="" kenBurns />
        ) : (
          <div style={{
            position: 'absolute',
            inset: 0,
            background: 'var(--gradient-hero-fallback)',
          }} />
        )}

        {/* Darkening gradients inside the masked area */}
        <div style={{
          position: 'absolute',
          inset: 0,
          background: 'var(--gradient-darken-bottom)',
        }} />
        <div style={{
          position: 'absolute',
          inset: 0,
          background: 'var(--gradient-darken-left)',
        }} />
      </motion.div>

      {/* Content */}
      <div className="hero-content" style={{
        position: 'absolute',
        bottom: '15%',
        left: 'var(--row-padding)',
        maxWidth: 600,
        zIndex: 2,
        padding: '1.5rem',
        borderRadius: 'var(--radius-lg)',
        background: 'linear-gradient(135deg, rgba(0,0,0,0.6) 0%, rgba(0,0,0,0.3) 100%)',
        backdropFilter: 'blur(8px)',
      }}>
        <motion.h1
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.6 }}
          style={{
            fontSize: 'clamp(2rem, 4vw, 3.5rem)',
            fontWeight: 800,
            lineHeight: 1.1,
            marginBottom: '1rem',
            textShadow: '0 2px 20px rgba(0,0,0,0.8), 0 1px 4px rgba(0,0,0,0.9)',
          }}
        >
          {item.title}
        </motion.h1>

        {/* Metadata badges */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.3, duration: 0.5 }}
          style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem', flexWrap: 'wrap' }}
        >
          {item.tmdbData?.voteAverage != null && item.tmdbData.voteAverage > 0 && (
            <span style={{
              display: 'flex', alignItems: 'center', gap: 4,
              background: 'rgba(212,165,49,0.15)', border: '1px solid rgba(212,165,49,0.3)',
              borderRadius: 4, padding: '3px 8px', fontSize: '0.8rem', fontWeight: 600, color: 'var(--accent)',
            }}>
              ★ {item.tmdbData.voteAverage.toFixed(1)}
            </span>
          )}
          {item.tmdbData?.releaseDate && (
            <span style={{ fontSize: '0.85rem', color: 'var(--text-primary)' }}>
              {new Date(item.tmdbData.releaseDate).getFullYear()}
            </span>
          )}
          {'seasons' in item && (
            <span style={{ fontSize: '0.85rem', color: 'var(--text-primary)' }}>
              {(item as any).seasons.length} Season{(item as any).seasons.length !== 1 ? 's' : ''}
            </span>
          )}
          {item.tmdbData?.genres?.slice(0, 3).map((g: string) => (
            <span key={g} style={{
              fontSize: '0.75rem', color: 'var(--text-secondary)',
              border: '1px solid rgba(255,255,255,0.2)', borderRadius: 3,
              background: 'rgba(255,255,255,0.05)',
              padding: '2px 6px',
            }}>
              {g}
            </span>
          ))}
        </motion.div>

        {item.tmdbData?.overview && (
          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4, duration: 0.6 }}
            style={{
              fontSize: '1rem',
              lineHeight: 1.5,
              color: 'var(--text-primary)',
              marginBottom: '1.5rem',
              textShadow: '0 1px 3px rgba(0,0,0,0.5)',
              display: '-webkit-box',
              WebkitLineClamp: 3,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {item.tmdbData.overview}
          </motion.p>
        )}

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.6, duration: 0.6 }}
          style={{ display: 'flex', gap: '0.75rem' }}
        >
          <button
            onClick={handlePlay}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 28px',
              fontSize: '1rem',
              fontWeight: 600,
              background: 'var(--accent)',
              color: 'var(--accent-fill)',
              borderRadius: 'var(--radius-sm)',
              transition: 'all 0.2s',
              boxShadow: '0 0 20px var(--accent-glow)',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = 'var(--accent-hover)'; e.currentTarget.style.boxShadow = '0 0 30px var(--accent-glow)'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'var(--accent)'; e.currentTarget.style.boxShadow = '0 0 20px var(--accent-glow)'; }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <polygon points="5,3 19,12 5,21" />
            </svg>
            Play
          </button>
          <button
            onClick={handleInfo}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 28px',
              fontSize: '1rem',
              fontWeight: 600,
              background: 'rgba(255, 255, 255, 0.1)',
              color: 'var(--text-primary)',
              borderRadius: 'var(--radius-sm)',
              transition: 'background 0.2s',
              border: '1px solid rgba(255,255,255,0.15)',
              backdropFilter: 'blur(8px)',
            }}
            onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255, 255, 255, 0.2)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'rgba(255, 255, 255, 0.1)')}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
            More Info
          </button>
        </motion.div>
      </div>

    </div>
  );
}
