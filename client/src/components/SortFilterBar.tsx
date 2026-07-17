import { motion } from 'framer-motion';

interface Props {
  genres: string[];
  sortBy: string;
  onSortChange: (val: string) => void;
  filterGenre: string;
  onFilterChange: (val: string) => void;
  itemCount: number;
}

const selectStyle: React.CSSProperties = {
  background: 'rgba(0,0,0,0.4)',
  color: 'var(--text-primary)',
  border: '1px solid var(--accent-border-subtle)',
  padding: '8px 12px',
  borderRadius: 'var(--radius-sm)',
  fontSize: '0.85rem',
  outline: 'none',
  cursor: 'pointer',
  minWidth: 160,
};

export default function SortFilterBar({ genres, sortBy, onSortChange, filterGenre, onFilterChange, itemCount }: Props) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.1 }}
      style={{
        display: 'flex',
        gap: '1rem',
        alignItems: 'center',
        flexWrap: 'wrap',
        marginBottom: '1.5rem',
        padding: '0.75rem 1rem',
        background: 'rgba(17,24,39,0.5)',
        border: '1px solid var(--accent-border-faint)',
        borderRadius: 'var(--radius-md)',
        backdropFilter: 'blur(8px)',
      }}
    >
      <select value={sortBy} onChange={e => onSortChange(e.target.value)} style={selectStyle}>
        <option value="name-asc">Name (A-Z)</option>
        <option value="name-desc">Name (Z-A)</option>
        <option value="rating-desc">Rating (High to Low)</option>
        <option value="rating-asc">Rating (Low to High)</option>
        <option value="year-desc">Year (Newest)</option>
        <option value="year-asc">Year (Oldest)</option>
      </select>

      <select value={filterGenre} onChange={e => onFilterChange(e.target.value)} style={selectStyle}>
        <option value="">All Genres</option>
        {genres.map(g => (
          <option key={g} value={g}>{g}</option>
        ))}
      </select>

      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginLeft: 'auto' }}>
        {itemCount} {itemCount === 1 ? 'title' : 'titles'}
      </span>
    </motion.div>
  );
}
