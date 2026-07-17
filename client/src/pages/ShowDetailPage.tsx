import { useEffect, useState, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { useLibraryStore, type TvShow, type Movie, type Episode } from '../stores/libraryStore';
import { useProgressStore } from '../stores/progressStore';
import api from '../api/client';
import { toast } from '../stores/toastStore';
import { TMDB_IMG, PROGRESS_STARTED, PROGRESS_COMPLETED } from '../utils/constants';
import { formatTime } from '../utils/time';
import CyclingImage from '../components/CyclingImage';

export default function ShowDetailPage() {
  const { showId, movieId } = useParams();
  const navigate = useNavigate();
  const { tvShows, movies, fetchLibrary } = useLibraryStore();
  const { progress, fetchProgress } = useProgressStore();
  const [selectedSeason, setSelectedSeason] = useState(1);
  const [skipIntroDuration, setSkipIntroDuration] = useState(0);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (tvShows.length === 0 && movies.length === 0) {
      fetchLibrary();
    }
    fetchProgress();
  }, []);

  const isMovie = !!movieId;
  const show = showId ? tvShows.find(s => s.id === showId) : undefined;
  const movie = movieId ? movies.find(m => m.id === movieId) : undefined;

  const item = show || movie;

  // Sort seasons: regular seasons first (ascending), specials (season 0) last
  const sortedSeasons = show?.seasons
    ? [...show.seasons].sort((a, b) => {
        if (a.seasonNumber === 0) return 1;
        if (b.seasonNumber === 0) return -1;
        return a.seasonNumber - b.seasonNumber;
      })
    : [];

  const currentSeason = sortedSeasons.find(s => s.seasonNumber === selectedSeason)
    || sortedSeasons[0];

  useEffect(() => {
    if (sortedSeasons[0]) {
      setSelectedSeason(sortedSeasons[0].seasonNumber);
    }
  }, [show?.id]);

  useEffect(() => {
    if (show) {
      api.get(`/library/skip-intro/${show.id}`).then(r => setSkipIntroDuration(r.data.introDuration || 0)).catch(() => {});
    }
  }, [show?.id]);

  if (!item) {
    return (
      <div className="page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh' }}>
        <p style={{ color: 'var(--text-secondary)' }}>Loading...</p>
      </div>
    );
  }

  const backdropPaths = item.tmdbData?.images?.backdrops
    ?? (item.tmdbData?.backdropPath ? [item.tmdbData.backdropPath] : []);
  const posterPaths = item.tmdbData?.images?.posters
    ?? (item.tmdbData?.posterPath ? [item.tmdbData.posterPath] : []);

  const playLayoutId = (id: string) => (prefersReducedMotion ? undefined : `play-${id}`);

  const handlePlay = (mediaId: string, thumbSrc?: string) => {
    navigate(`/play/${mediaId}`, { state: thumbSrc ? { thumbSrc } : undefined });
  };

  const handleOpenVlc = (mediaId: string) => {
    api.get(`/stream/${mediaId}/vlc`)
      .then(({ data }) => {
        window.open(data.vlcUrl, '_self');
      })
      .catch(() => toast.error('Could not open in VLC.'));
  };

  // Find the next episode to watch (first incomplete/unwatched)
  const getNextUpEpisode = (): Episode | null => {
    if (!show) return null;
    // Find the last episode with progress
    let lastWatchedEp: Episode | null = null;
    let lastWatchedTime = '';
    for (const season of show.seasons) {
      for (const ep of season.episodes) {
        const p = progress[ep.id];
        if (p && p.updatedAt > lastWatchedTime) {
          lastWatchedTime = p.updatedAt;
          lastWatchedEp = ep;
        }
      }
    }
    if (!lastWatchedEp) return show.seasons[0]?.episodes[0] || null;

    // If the last watched episode is incomplete (< 90%), resume it
    const lastProg = progress[lastWatchedEp.id];
    if (lastProg) {
      const ratio = lastProg.duration > 0 ? lastProg.currentTime / lastProg.duration : 0;
      if (ratio > PROGRESS_STARTED && ratio < PROGRESS_COMPLETED) return lastWatchedEp;
    }

    // Otherwise, find the next episode after the last watched
    for (const season of show.seasons) {
      for (const ep of season.episodes) {
        if (ep.seasonNumber > lastWatchedEp.seasonNumber ||
            (ep.seasonNumber === lastWatchedEp.seasonNumber && ep.episodeNumber > lastWatchedEp.episodeNumber)) {
          return ep;
        }
      }
    }
    return null;
  };

  const nextUpEpisode = show ? getNextUpEpisode() : null;
  const nextUpProgress = nextUpEpisode ? progress[nextUpEpisode.id] : null;
  const nextUpRatio = nextUpProgress && nextUpProgress.duration > 0
    ? nextUpProgress.currentTime / nextUpProgress.duration : 0;

  // Use shared formatTime utility (imported above)

  return (
    <div style={{ paddingBottom: '4rem' }}>
      {/* Backdrop Header */}
      <div className="show-backdrop" style={{ position: 'relative', height: '60vh', minHeight: 400, overflow: 'hidden' }}>
        <div style={{
          position: 'absolute',
          inset: 0,
          WebkitMaskImage: 'linear-gradient(to bottom, black 60%, transparent 100%)',
          maskImage: 'linear-gradient(to bottom, black 60%, transparent 100%)',
        }}>
          {backdropPaths.length > 0 ? (
            <CyclingImage paths={backdropPaths} size="w1280" alt="" kenBurns />
          ) : (
            <div style={{ position: 'absolute', inset: 0, background: 'var(--gradient-card-fallback)' }} />
          )}
          <div style={{ position: 'absolute', inset: 0, background: 'var(--gradient-darken-bottom)' }} />
          <div style={{ position: 'absolute', inset: 0, background: 'var(--gradient-darken-left)' }} />
        </div>

        <div style={{ position: 'absolute', bottom: '10%', left: 'var(--row-padding)', maxWidth: 700, zIndex: 2 }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '1.25rem', marginBottom: '0.5rem' }}>
            <motion.div
              layoutId={prefersReducedMotion ? undefined : `poster-${item.id}`}
              style={{
                width: 90,
                aspectRatio: '2/3',
                borderRadius: 'var(--radius-md)',
                overflow: 'hidden',
                flexShrink: 0,
                position: 'relative',
                boxShadow: 'var(--shadow-card)',
                background: posterPaths.length > 0 ? 'none' : 'var(--gradient-card-fallback)',
              }}
            >
              {posterPaths.length > 0 && (
                <CyclingImage paths={posterPaths} size="w185" alt="" />
              )}
            </motion.div>
            <motion.h1
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1, duration: 0.5 }}
              style={{ fontSize: 'clamp(2rem, 4vw, 3rem)', fontWeight: 800, minWidth: 0 }}
            >
              {item.title}
            </motion.h1>
          </div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.3, duration: 0.5 }}
            className="show-meta-row"
            style={{ display: 'flex', gap: '1rem', alignItems: 'center', marginBottom: '0.8rem', fontSize: '0.9rem', color: 'var(--text-secondary)' }}
          >
            {item.tmdbData?.rating ? (
              <span style={{ color: '#46d369', fontWeight: 600 }}>
                {Math.round(item.tmdbData.rating * 10)}% Match
              </span>
            ) : null}
            {item.tmdbData?.releaseDate && (
              <span>{item.tmdbData.releaseDate.split('-')[0]}</span>
            )}
            {item.tmdbData?.genres?.slice(0, 3).map(g => (
              <span key={g} style={{
                padding: '2px 8px',
                border: '1px solid var(--text-muted)',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.75rem',
              }}>
                {g}
              </span>
            ))}
          </motion.div>

          {item.tmdbData?.overview && (
            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4, duration: 0.5 }}
              style={{ fontSize: '0.95rem', lineHeight: 1.6, color: 'var(--text-secondary)', maxWidth: 600 }}
            >
              {item.tmdbData.overview}
            </motion.p>
          )}

          {/* Movie play button */}
          {isMovie && movie && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.5, duration: 0.5 }}
              style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem' }}
            >
              <motion.button
                layoutId={playLayoutId(movie.id)}
                onClick={() => navigate(`/play/${movie.id}`, { state: { thumbSrc: posterPaths[0] ? `${TMDB_IMG}/w1280${posterPaths[0]}` : undefined } })}
                style={{
                  display: 'flex', alignItems: 'center', gap: '8px',
                  padding: '12px 32px', fontSize: '1rem', fontWeight: 600,
                  background: 'var(--accent)', color: 'var(--accent-fill)', borderRadius: 'var(--radius-sm)',
                  boxShadow: '0 0 20px var(--accent-glow)',
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21" /></svg>
                Play
              </motion.button>
              <button
                onClick={() => handleOpenVlc(movie.id)}
                style={{
                  display: 'flex', alignItems: 'center', gap: '8px',
                  padding: '12px 24px', fontSize: '0.9rem', fontWeight: 600,
                  background: 'rgba(255,255,255,0.1)', color: 'var(--text-primary)', borderRadius: 'var(--radius-sm)',
                  border: '1px solid rgba(255,255,255,0.15)',
                }}
              >
                Open in VLC
              </button>
            </motion.div>
          )}
        </div>
      </div>

      {/* Next Up banner */}
      {show && nextUpEpisode && (
        <div style={{ padding: '0 var(--row-padding)', marginTop: '1.5rem' }}>
          <motion.div
            layoutId={playLayoutId(nextUpEpisode.id)}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3, duration: 0.4 }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '1rem',
              padding: '1rem 1.2rem',
              background: 'var(--accent-bg-subtle)',
              border: '1px solid var(--accent-border-subtle)',
              borderRadius: 'var(--radius-lg)',
              cursor: 'pointer',
              transition: 'background 0.2s',
            }}
            onMouseEnter={e => (e.currentTarget.style.background = 'var(--accent-bg-subtle-hover)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'var(--accent-bg-subtle)')}
            onClick={() => handlePlay(nextUpEpisode.id, nextUpEpisode.tmdbData?.stillPath ? `${TMDB_IMG}/w1280${nextUpEpisode.tmdbData.stillPath}` : undefined)}
          >
            {/* Play icon */}
            <div style={{
              width: 48, height: 48, borderRadius: '50%',
              background: 'var(--accent)', display: 'flex',
              alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              boxShadow: '0 0 20px var(--accent-glow)',
            }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" style={{ color: 'var(--accent-fill)' }}><polygon points="6,3 20,12 6,21" /></svg>
            </div>

            {/* Episode info */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '0.7rem', color: 'var(--accent)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '2px' }}>
                {nextUpRatio > PROGRESS_STARTED ? 'Continue Watching' : 'Next Up'}
              </div>
              <div style={{ fontSize: '0.95rem', fontWeight: 600 }}>
                S{nextUpEpisode.seasonNumber}E{nextUpEpisode.episodeNumber} - {nextUpEpisode.tmdbData?.episodeName || nextUpEpisode.episodeTitle || `Episode ${nextUpEpisode.episodeNumber}`}
              </div>
              {nextUpRatio > PROGRESS_STARTED && nextUpProgress && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                  <div style={{ flex: 1, maxWidth: 120, height: 3, background: 'rgba(255,255,255,0.1)', borderRadius: 2 }}>
                    <div style={{ width: `${nextUpRatio * 100}%`, height: '100%', background: 'var(--accent)', borderRadius: 2 }} />
                  </div>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                    {formatTime(nextUpProgress.currentTime)} / {formatTime(nextUpProgress.duration)}
                  </span>
                </div>
              )}
            </div>

            {/* Arrow */}
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth="2" style={{ flexShrink: 0 }}>
              <path d="M9 18l6-6-6-6" />
            </svg>
          </motion.div>
        </div>
      )}

      {/* Trailer */}
      {item.tmdbData?.trailerKey && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3, duration: 0.5 }}
          style={{ padding: '0 var(--row-padding)', marginBottom: '2rem' }}
        >
          <h3 style={{ fontSize: '1.1rem', marginBottom: '0.75rem', color: 'var(--text-primary)' }}>Trailer</h3>
          <div style={{
            position: 'relative', width: '100%', maxWidth: 720,
            aspectRatio: '16/9', borderRadius: 'var(--radius-md)', overflow: 'hidden',
            boxShadow: 'var(--shadow-card)',
          }}>
            <iframe
              src={`https://www.youtube.com/embed/${item.tmdbData.trailerKey}?rel=0`}
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 'none' }}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope"
              allowFullScreen
              title="Trailer"
            />
          </div>
        </motion.div>
      )}

      {/* Cast */}
      {item.tmdbData?.cast && item.tmdbData.cast.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4, duration: 0.5 }}
          style={{ padding: '0 var(--row-padding)', marginBottom: '2rem' }}
        >
          <h3 style={{ fontSize: '1.1rem', marginBottom: '0.75rem', color: 'var(--text-primary)' }}>
            Cast
            {item.tmdbData.director && (
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginLeft: '1rem', fontWeight: 400 }}>
                Directed by {item.tmdbData.director}
              </span>
            )}
          </h3>
          <div style={{ position: 'relative' }}>
            {/* Scroll left */}
            <button
              className="scroll-arrow"
              onClick={() => {
                const el = document.getElementById('cast-scroll');
                if (el) el.scrollBy({ left: -400, behavior: 'smooth' });
              }}
              style={{
                position: 'absolute', left: -16, top: 0, bottom: 0, width: 48,
                zIndex: 20, background: 'transparent', display: 'flex',
                alignItems: 'center', justifyContent: 'center',
                fontSize: '1.5rem', opacity: 0.6, transition: 'opacity 0.2s',
              }}
              onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
              onMouseLeave={e => (e.currentTarget.style.opacity = '0.6')}
            >&#8249;</button>
            {/* Scroll right */}
            <button
              className="scroll-arrow"
              onClick={() => {
                const el = document.getElementById('cast-scroll');
                if (el) el.scrollBy({ left: 400, behavior: 'smooth' });
              }}
              style={{
                position: 'absolute', right: -16, top: 0, bottom: 0, width: 48,
                zIndex: 20, background: 'transparent', display: 'flex',
                alignItems: 'center', justifyContent: 'center',
                fontSize: '1.5rem', opacity: 0.6, transition: 'opacity 0.2s',
              }}
              onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
              onMouseLeave={e => (e.currentTarget.style.opacity = '0.6')}
            >&#8250;</button>
          <div id="cast-scroll" style={{
            display: 'flex', gap: '1rem', overflowX: 'auto', paddingBottom: '0.5rem',
          }} className="hide-scrollbar">
            {item.tmdbData.cast.map((person: any) => (
              <div key={person.id} style={{ flexShrink: 0, width: 120, textAlign: 'center' }}>
                <div style={{
                  width: 100, height: 100, borderRadius: '50%', margin: '0 auto 8px',
                  overflow: 'hidden', background: 'var(--bg-card)',
                }}>
                  {person.profilePath ? (
                    <img
                      src={`${TMDB_IMG}/w185${person.profilePath}`}
                      alt={person.name}
                      loading="lazy"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <div style={{
                      width: '100%', height: '100%', display: 'flex',
                      alignItems: 'center', justifyContent: 'center',
                      fontSize: '2rem', color: 'var(--text-muted)',
                    }}>
                      &#128100;
                    </div>
                  )}
                </div>
                <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {person.name}
                </div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                  {person.character}
                </div>
              </div>
            ))}
          </div>
          </div>
        </motion.div>
      )}

      {/* Season selector + Episode list (TV Shows only) */}
      {show && (
        <div style={{ padding: '0 var(--row-padding)', marginTop: '1rem' }}>
          {/* Season tabs */}
          {sortedSeasons.length > 1 && (
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
              {sortedSeasons.map(season => (
                <button
                  key={season.seasonNumber}
                  onClick={() => setSelectedSeason(season.seasonNumber)}
                  style={{
                    padding: '8px 20px',
                    fontSize: '0.9rem',
                    fontWeight: selectedSeason === season.seasonNumber ? 600 : 400,
                    background: selectedSeason === season.seasonNumber ? 'rgba(255,255,255,0.1)' : 'transparent',
                    color: selectedSeason === season.seasonNumber ? 'var(--text-primary)' : 'var(--text-secondary)',
                    border: '1px solid',
                    borderColor: selectedSeason === season.seasonNumber ? 'rgba(255,255,255,0.2)' : 'transparent',
                    borderRadius: 'var(--radius-sm)',
                    transition: 'all 0.2s ease',
                  }}
                >
                  {season.seasonNumber === 0 ? 'Specials' : `Season ${season.seasonNumber}`}
                </button>
              ))}
            </div>
          )}

          {/* Skip Intro Config */}
          <div style={{
            marginBottom: '1rem',
            display: 'flex', alignItems: 'center', gap: '0.5rem',
            fontSize: '0.8rem', color: 'var(--text-muted)',
          }}>
            <span>Skip intro:</span>
            <input
              type="number"
              min="0"
              max="600"
              value={skipIntroDuration}
              onChange={e => setSkipIntroDuration(Number(e.target.value))}
              style={{
                width: 60, padding: '2px 6px', background: 'var(--bg-card)',
                border: '1px solid rgba(255,255,255,0.1)', borderRadius: 4,
                color: 'var(--text-primary)', fontSize: '0.8rem',
              }}
            />
            <span>seconds</span>
            <button
              onClick={() => {
                api.put(`/library/skip-intro/${show!.id}`, { introDuration: skipIntroDuration })
                  .then(() => toast.success('Skip-intro duration saved.'))
                  .catch(() => toast.error('Failed to save skip-intro duration.'));
              }}
              style={{
                padding: '2px 8px', fontSize: '0.75rem',
                background: 'var(--accent)', color: 'var(--accent-fill)',
                border: 'none', borderRadius: 4, cursor: 'pointer',
              }}
            >Save</button>
          </div>

          {/* Episode list */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
            {currentSeason?.episodes.map((ep, i) => {
              const epProgress = progress[ep.id];
              const progressRatio = epProgress && epProgress.duration > 0
                ? epProgress.currentTime / epProgress.duration
                : 0;
              const still = ep.tmdbData?.stillPath
                ? `${TMDB_IMG}/w300${ep.tmdbData.stillPath}`
                : null;

              return (
                <motion.div
                  key={ep.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.05, duration: 0.3 }}
                  className="episode-row"
                  style={{
                    display: 'flex',
                    gap: '1rem',
                    padding: '1rem',
                    borderRadius: 'var(--radius-md)',
                    background: 'rgba(255,255,255,0.03)',
                    cursor: 'pointer',
                    transition: 'background 0.2s ease',
                    alignItems: 'center',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.08)')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.03)')}
                  onClick={() => handlePlay(ep.id, still ?? undefined)}
                >
                  {/* Episode number */}
                  <div className="episode-num" style={{ width: 30, textAlign: 'center', fontSize: '1.2rem', color: 'var(--text-muted)', fontWeight: 600, flexShrink: 0 }}>
                    {ep.episodeNumber}
                  </div>

                  {/* Thumbnail */}
                  <motion.div layoutId={playLayoutId(ep.id)} className="episode-thumb" style={{
                    width: 160, height: 90, borderRadius: 'var(--radius-sm)',
                    overflow: 'hidden', flexShrink: 0, position: 'relative',
                    background: 'rgba(255,255,255,0.05)',
                  }}>
                    {still ? (
                      <img src={still} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} loading="lazy" />
                    ) : (
                      <div style={{
                        width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                        background: 'linear-gradient(135deg, #111827, #0a1628)',
                      }}>
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="rgba(255,255,255,0.2)"><polygon points="5,3 19,12 5,21" /></svg>
                      </div>
                    )}
                    {/* Progress bar */}
                    {progressRatio > PROGRESS_STARTED && (
                      <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 3, background: 'rgba(255,255,255,0.2)' }}>
                        <div style={{ width: `${progressRatio * 100}%`, height: '100%', background: 'var(--accent)' }} />
                      </div>
                    )}
                  </motion.div>

                  {/* Info */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                      <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>
                        {ep.tmdbData?.episodeName || ep.episodeTitle || `Episode ${ep.episodeNumber}`}
                      </span>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexShrink: 0 }}>
                        <span style={{
                          padding: '2px 6px', fontSize: '0.65rem', fontWeight: 600,
                          background: ep.canPlayInBrowser ? 'rgba(70,211,105,0.2)' : 'rgba(229,9,20,0.2)',
                          color: ep.canPlayInBrowser ? '#46d369' : 'var(--accent)',
                          borderRadius: '3px',
                        }}>
                          {ep.fileExtension.replace('.', '').toUpperCase()}
                        </span>
                      </div>
                    </div>
                    {ep.tmdbData?.episodeOverview && (
                      <p style={{
                        fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.4,
                        display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                      }}>
                        {ep.tmdbData.episodeOverview}
                      </p>
                    )}
                    {epProgress && progressRatio > PROGRESS_STARTED && progressRatio < PROGRESS_COMPLETED && (
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                        {formatTime(epProgress.currentTime)} watched
                      </span>
                    )}
                  </div>

                  {/* Play / VLC buttons */}
                  <div style={{ display: 'flex', gap: '6px', flexShrink: 0, alignItems: 'center' }}>
                    <button
                      onClick={(e) => { e.stopPropagation(); handlePlay(ep.id, still ?? undefined); }}
                      style={{
                        width: 36, height: 36, borderRadius: '50%',
                        border: '1px solid rgba(255,255,255,0.3)', display: 'flex',
                        alignItems: 'center', justifyContent: 'center',
                        transition: 'border-color 0.2s, background 0.2s',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.borderColor = 'white'; e.currentTarget.style.background = 'rgba(255,255,255,0.1)'; }}
                      onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.3)'; e.currentTarget.style.background = 'transparent'; }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="white"><polygon points="5,3 19,12 5,21" /></svg>
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleOpenVlc(ep.id); }}
                      title="Open in VLC"
                      className="ep-vlc-btn"
                      style={{
                        padding: '4px 8px', fontSize: '0.65rem', fontWeight: 600,
                        borderRadius: 'var(--radius-sm)', border: '1px solid rgba(255,255,255,0.2)',
                        color: 'var(--text-muted)', transition: 'all 0.2s',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.4)'; e.currentTarget.style.color = 'var(--text-primary)'; }}
                      onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.2)'; e.currentTarget.style.color = 'var(--text-muted)'; }}
                    >
                      VLC
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
