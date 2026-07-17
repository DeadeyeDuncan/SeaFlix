import { useEffect, useState, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useLibraryStore } from '../stores/libraryStore';
import MediaCard from '../components/cards/MediaCard';
import SortFilterBar from '../components/SortFilterBar';
import { SkeletonCard } from '../components/SkeletonCard';

export default function MoviesPage() {
  const { movies, isLoading, fetchLibrary } = useLibraryStore();
  const [sortBy, setSortBy] = useState('name-asc');
  const [filterGenre, setFilterGenre] = useState('');

  useEffect(() => {
    if (movies.length === 0) fetchLibrary();
  }, []);

  const genres = useMemo(() => {
    const set = new Set<string>();
    for (const m of movies) {
      for (const g of m.tmdbData?.genres || []) set.add(g);
    }
    return [...set].sort();
  }, [movies]);

  const filtered = useMemo(() => {
    let items = [...movies];

    if (filterGenre) {
      items = items.filter(m => m.tmdbData?.genres?.includes(filterGenre));
    }

    switch (sortBy) {
      case 'name-asc': items.sort((a, b) => a.title.localeCompare(b.title)); break;
      case 'name-desc': items.sort((a, b) => b.title.localeCompare(a.title)); break;
      case 'rating-desc': items.sort((a, b) => (b.tmdbData?.rating ?? 0) - (a.tmdbData?.rating ?? 0)); break;
      case 'rating-asc': items.sort((a, b) => (a.tmdbData?.rating ?? 0) - (b.tmdbData?.rating ?? 0)); break;
      case 'year-desc': items.sort((a, b) => (b.year ?? 0) - (a.year ?? 0)); break;
      case 'year-asc': items.sort((a, b) => (a.year ?? 0) - (b.year ?? 0)); break;
    }

    return items;
  }, [movies, sortBy, filterGenre]);

  if (isLoading && movies.length === 0) {
    return (
      <div className="page" style={{ padding: 'calc(var(--nav-height) + 2rem) var(--row-padding) 4rem' }}>
        <div className="skeleton" style={{ width: 200, height: 28, marginBottom: 16, borderRadius: 4 }} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 20 }}>
          {Array.from({ length: 20 }, (_, i) => <SkeletonCard key={i} />)}
        </div>
      </div>
    );
  }

  return (
    <div className="page grid-page" style={{ padding: 'calc(var(--nav-height) + 2rem) var(--row-padding) 4rem' }}>
      <motion.h1
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        style={{ fontSize: '2rem', fontWeight: 700, marginBottom: '1rem' }}
      >
        Movies
      </motion.h1>

      <SortFilterBar
        genres={genres}
        sortBy={sortBy}
        onSortChange={setSortBy}
        filterGenre={filterGenre}
        onFilterChange={setFilterGenre}
        itemCount={filtered.length}
      />

      <div className="media-grid" style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
        gap: '1.5rem',
      }}>
        {filtered.map((movie, i) => (
          <MediaCard key={movie.id} item={movie} index={i} />
        ))}
      </div>

      {!isLoading && filtered.length === 0 && (
        <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginTop: '4rem' }}>
          {filterGenre ? `No movies in "${filterGenre}"` : 'No movies found'}
        </p>
      )}
    </div>
  );
}
