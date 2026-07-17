import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import api from '../api/client';
import MediaCard from '../components/cards/MediaCard';
import type { Movie, TvShow } from '../stores/libraryStore';

export default function SearchPage() {
  const [params] = useSearchParams();
  const query = params.get('q') || '';
  const [results, setResults] = useState<(Movie | TvShow)[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      return;
    }
    setError(null);
    setLoading(true);
    api.get(`/search?q=${encodeURIComponent(query)}`)
      .then(({ data }) => setResults(data))
      .catch(() => {
        setError('Search failed. Please try again.');
      })
      .finally(() => setLoading(false));
  }, [query]);

  return (
    <div className="page grid-page" style={{ padding: 'calc(var(--nav-height) + 2rem) var(--row-padding) 4rem' }}>
      <motion.h1
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '2rem', color: 'var(--text-secondary)' }}
      >
        {query ? `Results for "${query}"` : 'Search'}
      </motion.h1>

      {error && (
        <div style={{ color: '#e74c3c', textAlign: 'center', padding: '2rem', fontSize: '0.9rem' }}>
          {error}
        </div>
      )}

      {results.length > 0 ? (
        <motion.div
          className="media-grid"
          initial={prefersReducedMotion ? false : 'hidden'}
          animate="visible"
          variants={{
            hidden: {},
            visible: { transition: { staggerChildren: prefersReducedMotion ? 0 : 0.04 } },
          }}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
            gap: '1.5rem',
            opacity: loading ? 0.5 : 1,
            transition: 'opacity 0.2s ease',
          }}
        >
          {results.map((item) => (
            <motion.div
              key={item.id}
              variants={{
                hidden: prefersReducedMotion ? {} : { opacity: 0, y: 12 },
                visible: { opacity: 1, y: 0 },
              }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.3 }}
            >
              <MediaCard item={item} index={0} />
            </motion.div>
          ))}
        </motion.div>
      ) : loading ? (
        <p style={{ color: 'var(--text-muted)' }}>Searching...</p>
      ) : query ? (
        <p style={{ color: 'var(--text-muted)', textAlign: 'center', marginTop: '4rem' }}>
          No results found for "{query}"
        </p>
      ) : null}
    </div>
  );
}
