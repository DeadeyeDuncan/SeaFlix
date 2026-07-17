import { useCallback, useEffect, useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useLibraryStore } from '../stores/libraryStore';
import { useProgressStore } from '../stores/progressStore';
import HeroCard from '../components/cards/HeroCard';
import ContentRow from '../components/rows/ContentRow';
import ContinueWatchingRow from '../components/rows/ContinueWatchingRow';
import ReleaseTimeline from '../components/timeline/ReleaseTimeline';
import YouTubeRow from '../components/rows/YouTubeRow';
import { useYouTubeStore } from '../stores/youtubeStore';
import { SkeletonHero, SkeletonRow } from '../components/SkeletonCard';
import type { Movie, TvShow } from '../stores/libraryStore';
import api from '../api/client';
import { toast } from '../stores/toastStore';

export default function HomePage() {
  const { movies, tvShows, continueWatching, nextUp, recentlyAdded, isLoading, fetchLibrary } = useLibraryStore();
  const { fetchProgress } = useProgressStore();
  const { videos: youtubeVideos, fetchVideos: fetchYouTube } = useYouTubeStore();
  const [heroItem, setHeroItem] = useState<Movie | TvShow | null>(null);
  const [collections, setCollections] = useState<{ title: string; items: any[] }[]>([]);
  const [hiddenRecent, setHiddenRecent] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem('seaflix-hidden-recent') || '[]')); } catch { return new Set(); }
  });

  const handleRemoveProgress = useCallback((mediaId: string) => {
    api.delete(`/progress/${mediaId}`)
      .then(() => fetchLibrary())
      .catch(() => toast.error('Failed to remove from Continue Watching.'));
  }, [fetchLibrary]);

  const handleHideRecent = useCallback((id: string) => {
    setHiddenRecent(prev => {
      const next = new Set(prev);
      next.add(id);
      localStorage.setItem('seaflix-hidden-recent', JSON.stringify([...next]));
      return next;
    });
  }, []);

  const filteredRecent = useMemo(() => recentlyAdded.filter(i => !hiddenRecent.has(i.id)), [recentlyAdded, hiddenRecent]);

  useEffect(() => {
    fetchLibrary();
    fetchProgress();
    fetchYouTube();
    api.get('/library/collections').then(r => setCollections(r.data)).catch(() => {});
  }, []);

  useEffect(() => {
    const allItems = [...movies, ...tvShows].filter(item => item.tmdbData?.backdropPath);
    const pool = allItems.length > 0 ? allItems : [...movies, ...tvShows];
    if (pool.length === 0) return;

    const pickRandom = () => {
      let next = pool[Math.floor(Math.random() * pool.length)];
      // Avoid showing the same item twice in a row
      if (pool.length > 1) {
        while (next.id === heroItem?.id) {
          next = pool[Math.floor(Math.random() * pool.length)];
        }
      }
      setHeroItem(next);
    };

    if (!heroItem) pickRandom();
    const interval = setInterval(pickRandom, 30000);
    return () => clearInterval(interval);
  }, [movies, tvShows]);

  // Group TV shows by genre (memoized — must be before early return to satisfy hook rules)
  const genreGroups = useMemo(() => {
    const groups = new Map<string, TvShow[]>();
    for (const show of tvShows) {
      const genres = show.tmdbData?.genres || ['Uncategorized'];
      for (const genre of genres) {
        if (!groups.has(genre)) groups.set(genre, []);
        groups.get(genre)!.push(show);
      }
    }
    return groups;
  }, [tvShows]);

  if (isLoading && movies.length === 0) {
    return (
      <div style={{ paddingBottom: '4rem' }}>
        <SkeletonHero />
        <div style={{ marginTop: '-5rem', position: 'relative', zIndex: 5 }}>
          <SkeletonRow />
          <SkeletonRow />
          <SkeletonRow />
        </div>
      </div>
    );
  }

  return (
    <div style={{ paddingBottom: '4rem' }} className="home-page">
      {/* Hero Banner — crossfade on rotation */}
      <AnimatePresence mode="wait">
        {heroItem && (
          <motion.div
            key={heroItem.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.8, ease: 'easeInOut' }}
          >
            <HeroCard item={heroItem} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Content Rows */}
      <div className="content-rows" style={{ marginTop: heroItem ? '-5rem' : 'calc(var(--nav-height) + 2rem)', position: 'relative', zIndex: 5 }}>
        {(continueWatching.length > 0 || nextUp.length > 0) && (
          <ContinueWatchingRow items={[...continueWatching, ...nextUp]} onRemove={handleRemoveProgress} />
        )}

        {filteredRecent.length > 0 && (
          <ContentRow title="Recently Added" items={filteredRecent} onDismiss={handleHideRecent} />
        )}

        {movies.length > 0 && (
          <ContentRow title="Movies" items={movies} linkTo="/movies" />
        )}

        {tvShows.length > 0 && (
          <ContentRow title="TV Shows" items={tvShows} linkTo="/tv" />
        )}

        {/* Genre rows */}
        {[...genreGroups.entries()]
          .filter(([_, items]) => items.length >= 2)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([genre, items]) => (
            <ContentRow key={genre} title={genre} items={items} linkTo={`/genre/${encodeURIComponent(genre)}`} />
          ))
        }

        {collections.map(col => (
          <ContentRow key={col.title} title={col.title} items={col.items} />
        ))}

        {youtubeVideos.length > 0 && (
          <YouTubeRow videos={youtubeVideos} />
        )}
      </div>

      {/* Release Timeline */}
      <ReleaseTimeline movies={movies} tvShows={tvShows} />
    </div>
  );
}
