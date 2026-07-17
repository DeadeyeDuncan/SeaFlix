import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useLibraryStore } from '../stores/libraryStore';
import MediaCard from '../components/cards/MediaCard';

export default function GenrePage() {
  const { genre } = useParams<{ genre: string }>();
  const { movies, tvShows, fetchLibrary } = useLibraryStore();

  useEffect(() => {
    if (movies.length === 0 && tvShows.length === 0) fetchLibrary();
  }, []);

  const decodedGenre = decodeURIComponent(genre || '');
  const items = [...movies, ...tvShows].filter(item =>
    item.tmdbData?.genres?.includes(decodedGenre)
  );

  return (
    <div className="page grid-page" style={{ padding: 'calc(var(--nav-height) + 2rem) var(--row-padding) 4rem' }}>
      <motion.h1
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        style={{ fontSize: '2rem', fontWeight: 700, marginBottom: '2rem' }}
      >
        {decodedGenre}
      </motion.h1>

      <div className="media-grid" style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
        gap: '1.5rem',
      }}>
        {items.map((item, i) => (
          <MediaCard key={item.id} item={item} index={i} />
        ))}
      </div>

      {items.length === 0 && (
        <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginTop: '4rem' }}>
          No items found in this genre
        </p>
      )}
    </div>
  );
}
