import { useState, useRef, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useLibraryStore, type Movie, type TvShow } from '../stores/libraryStore';
import { TMDB_IMG } from '../utils/constants';

type FilterMode = 'all' | 'movies' | 'tv';

interface WheelItem {
  id: string;
  title: string;
  poster: string | null;
  type: 'movie' | 'tv';
}

export default function RandomPage() {
  const navigate = useNavigate();
  const { movies, tvShows, fetchLibrary } = useLibraryStore();
  const [filter, setFilter] = useState<FilterMode>('all');
  const [spinning, setSpinning] = useState(false);
  const [winner, setWinner] = useState<WheelItem | null>(null);
  const [visibleIndex, setVisibleIndex] = useState(0);
  const spinTimer = useRef<ReturnType<typeof setTimeout>[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (movies.length === 0 && tvShows.length === 0) fetchLibrary();
  }, []);

  const getPool = useCallback((): WheelItem[] => {
    const items: WheelItem[] = [];
    if (filter !== 'tv') {
      for (const m of movies) {
        items.push({
          id: m.id,
          title: m.title,
          poster: m.tmdbData?.posterPath ? `${TMDB_IMG}/w342${m.tmdbData.posterPath}` : null,
          type: 'movie',
        });
      }
    }
    if (filter !== 'movies') {
      for (const s of tvShows) {
        items.push({
          id: s.id,
          title: s.title,
          poster: s.tmdbData?.posterPath ? `${TMDB_IMG}/w342${s.tmdbData.posterPath}` : null,
          type: 'tv',
        });
      }
    }
    return items;
  }, [movies, tvShows, filter]);

  const spin = () => {
    const pool = getPool();
    if (pool.length === 0) return;

    setSpinning(true);
    setWinner(null);

    // Clear any existing timers
    spinTimer.current.forEach(clearTimeout);
    spinTimer.current = [];

    // Pick the winner upfront
    const winnerIdx = Math.floor(Math.random() * pool.length);
    const chosen = pool[winnerIdx];

    // Roulette effect: cycle through items with decreasing speed
    // Total ~3.5 seconds, starts fast and decelerates
    const totalSteps = 30 + Math.floor(Math.random() * 15);
    let elapsed = 0;

    for (let i = 0; i < totalSteps; i++) {
      // Easing: starts at ~40ms intervals, decelerates to ~200ms at end
      const progress = i / totalSteps;
      const eased = progress * progress; // quadratic ease-in
      const interval = 40 + eased * 180;
      elapsed += interval;

      const stepIndex = i;
      const isLast = i === totalSteps - 1;

      const timer = setTimeout(() => {
        if (isLast) {
          // Land on the winner
          setVisibleIndex(winnerIdx);
          // Brief pause then reveal
          const revealTimer = setTimeout(() => {
            setSpinning(false);
            setWinner(chosen);
          }, 400);
          spinTimer.current.push(revealTimer);
        } else {
          // Random index while spinning
          setVisibleIndex(Math.floor(Math.random() * pool.length));
        }
      }, elapsed);

      spinTimer.current.push(timer);
    }
  };

  useEffect(() => {
    return () => spinTimer.current.forEach(clearTimeout);
  }, []);

  const pool = getPool();
  const currentItem = pool[visibleIndex % pool.length] || null;

  const handleGo = () => {
    if (!winner) return;
    if (winner.type === 'movie') {
      navigate(`/movie/${winner.id}`);
    } else {
      navigate(`/show/${winner.id}`);
    }
  };

  const filterButtons: { mode: FilterMode; label: string }[] = [
    { mode: 'all', label: 'All' },
    { mode: 'movies', label: 'Movies' },
    { mode: 'tv', label: 'TV Shows' },
  ];

  return (
    <div
      ref={containerRef}
      className="page"
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '2rem',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Background ambience */}
      <div style={{
        position: 'absolute',
        inset: 0,
        background: 'var(--accent-radial-glow)',
        pointerEvents: 'none',
      }} />

      {/* Title */}
      <motion.h1
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        style={{
          fontFamily: 'var(--font-display)',
          fontSize: 'clamp(1.5rem, 3vw, 2.2rem)',
          fontWeight: 900,
          color: 'var(--accent)',
          textShadow: '0 0 30px var(--accent-glow)',
          marginBottom: '2rem',
          textAlign: 'center',
          letterSpacing: '2px',
        }}
      >
        SPIN THE WHEEL
      </motion.h1>

      {/* Filter buttons */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.1 }}
        style={{ display: 'flex', gap: '0.5rem', marginBottom: '2.5rem' }}
      >
        {filterButtons.map(fb => (
          <button
            key={fb.mode}
            onClick={() => { if (!spinning) { setFilter(fb.mode); setWinner(null); } }}
            style={{
              padding: '8px 20px',
              fontSize: '0.85rem',
              fontWeight: 600,
              borderRadius: 'var(--radius-md)',
              transition: 'all 0.2s',
              background: filter === fb.mode ? 'var(--accent)' : 'rgba(255,255,255,0.08)',
              color: filter === fb.mode ? 'var(--accent-fill)' : 'var(--text-secondary)',
              border: filter === fb.mode ? 'none' : '1px solid rgba(255,255,255,0.1)',
              cursor: spinning ? 'not-allowed' : 'pointer',
              opacity: spinning ? 0.5 : 1,
            }}
          >
            {fb.label}
          </button>
        ))}
      </motion.div>

      {/* Roulette display */}
      <div className="random-card-area" style={{
        position: 'relative',
        width: 280,
        height: 420,
        marginBottom: '2.5rem',
      }}>
        {/* Wheel frame / border */}
        <div style={{
          position: 'absolute',
          inset: -4,
          borderRadius: 'var(--radius-lg)',
          border: `3px solid ${spinning ? 'var(--accent)' : 'rgba(255,255,255,0.15)'}`,
          transition: 'border-color 0.3s',
          boxShadow: spinning ? '0 0 30px var(--accent-glow), inset 0 0 30px var(--accent-glow)' : 'var(--shadow-card)',
          pointerEvents: 'none',
          zIndex: 2,
        }} />

        {/* Card display area */}
        <AnimatePresence mode="wait">
          {currentItem && (spinning || winner) ? (
            <motion.div
              key={spinning ? `spin-${visibleIndex}` : `winner-${winner?.id}`}
              initial={{ opacity: 0, scale: 0.9, rotateY: 90 }}
              animate={{
                opacity: 1,
                scale: winner ? 1.02 : 1,
                rotateY: 0,
              }}
              exit={{ opacity: 0, scale: 0.9, rotateY: -90 }}
              transition={{
                duration: spinning ? 0.06 : 0.4,
                ease: spinning ? 'linear' : 'easeOut',
              }}
              style={{
                width: '100%',
                height: '100%',
                borderRadius: 'var(--radius-lg)',
                overflow: 'hidden',
                position: 'relative',
              }}
            >
              {(winner || currentItem).poster ? (
                <img
                  src={(winner || currentItem).poster!}
                  alt={(winner || currentItem).title}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : (
                <div style={{
                  width: '100%',
                  height: '100%',
                  background: 'var(--gradient-card-fallback)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '1.5rem',
                  textAlign: 'center',
                  fontSize: '1.2rem',
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                }}>
                  {(winner || currentItem).title}
                </div>
              )}

              {/* Title overlay at bottom */}
              <div style={{
                position: 'absolute',
                bottom: 0,
                left: 0,
                right: 0,
                padding: '3rem 1rem 1rem',
                background: 'linear-gradient(transparent, rgba(0,0,0,0.9))',
              }}>
                <div style={{
                  fontSize: '1rem',
                  fontWeight: 700,
                  textAlign: 'center',
                  textShadow: '0 2px 8px rgba(0,0,0,0.8)',
                }}>
                  {(winner || currentItem).title}
                </div>
                <div style={{
                  fontSize: '0.7rem',
                  color: 'var(--accent)',
                  textAlign: 'center',
                  marginTop: '4px',
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '1px',
                }}>
                  {(winner || currentItem).type === 'movie' ? 'Movie' : 'TV Show'}
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              style={{
                width: '100%',
                height: '100%',
                borderRadius: 'var(--radius-lg)',
                background: 'var(--gradient-card-fallback)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '1rem',
              }}
            >
              {/* Compass rose / wheel icon */}
              <svg width="80" height="80" viewBox="0 0 100 100" fill="none" style={{ opacity: 0.3 }}>
                <circle cx="50" cy="50" r="45" stroke="var(--accent)" strokeWidth="2" />
                <circle cx="50" cy="50" r="35" stroke="var(--accent)" strokeWidth="1" opacity="0.5" />
                <circle cx="50" cy="50" r="4" fill="var(--accent)" />
                <path d="M50 10 L54 46 L50 50 L46 46 Z" fill="var(--accent)" opacity="0.8" />
                <path d="M50 90 L54 54 L50 50 L46 54 Z" fill="var(--text-secondary)" opacity="0.5" />
                <path d="M10 50 L46 46 L50 50 L46 54 Z" fill="var(--text-secondary)" opacity="0.5" />
                <path d="M90 50 L54 46 L50 50 L54 54 Z" fill="var(--accent)" opacity="0.8" />
              </svg>
              <span style={{
                color: 'var(--text-muted)',
                fontSize: '0.9rem',
                fontWeight: 500,
              }}>
                {pool.length} titles ready
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Winner glow effect */}
        {winner && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            style={{
              position: 'absolute',
              inset: -20,
              borderRadius: '20px',
              background: 'radial-gradient(ellipse, var(--accent-glow) 0%, transparent 70%)',
              pointerEvents: 'none',
              zIndex: -1,
            }}
          />
        )}
      </div>

      {/* Spin / Go buttons */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}
      >
        {!winner ? (
          <button
            onClick={spin}
            disabled={spinning || pool.length === 0}
            style={{
              padding: '14px 48px',
              fontSize: '1.1rem',
              fontWeight: 700,
              background: spinning ? 'rgba(255,255,255,0.1)' : 'var(--accent)',
              color: spinning ? 'var(--text-secondary)' : 'var(--accent-fill)',
              borderRadius: 'var(--radius-lg)',
              transition: 'all 0.3s',
              boxShadow: spinning ? 'none' : '0 0 25px var(--accent-glow)',
              cursor: spinning || pool.length === 0 ? 'not-allowed' : 'pointer',
              letterSpacing: '1px',
              textTransform: 'uppercase',
            }}
          >
            {spinning ? 'Spinning...' : 'Spin'}
          </button>
        ) : (
          <>
            <button
              onClick={handleGo}
              style={{
                padding: '14px 40px',
                fontSize: '1.1rem',
                fontWeight: 700,
                background: 'var(--accent)',
                color: 'var(--accent-fill)',
                borderRadius: 'var(--radius-lg)',
                boxShadow: '0 0 25px var(--accent-glow)',
                cursor: 'pointer',
                letterSpacing: '1px',
                textTransform: 'uppercase',
              }}
            >
              Go
            </button>
            <button
              onClick={() => { setWinner(null); spin(); }}
              style={{
                padding: '14px 32px',
                fontSize: '1rem',
                fontWeight: 600,
                background: 'rgba(255,255,255,0.08)',
                color: 'var(--text-primary)',
                borderRadius: 'var(--radius-lg)',
                border: '1px solid rgba(255,255,255,0.15)',
                cursor: 'pointer',
              }}
            >
              Re-spin
            </button>
          </>
        )}
      </motion.div>

      {/* Pool count */}
      <p style={{
        marginTop: '1.5rem',
        fontSize: '0.8rem',
        color: 'var(--text-muted)',
      }}>
        {pool.length} {filter === 'movies' ? 'movies' : filter === 'tv' ? 'shows' : 'titles'} in the pool
      </p>
    </div>
  );
}
