import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useUiStore } from '../../stores/uiStore';
import { useThemeStore, THEMES } from '../../stores/themeStore';
import { useLibraryStore } from '../../stores/libraryStore';
import ThemeSelector from './ThemeSelector';
import VTLink from '../VTLink';

const NAV_LINKS = [
  { to: '/', label: 'Home' },
  { to: '/tv', label: 'TV Shows' },
  { to: '/movies', label: 'Movies' },
  { to: '/random', label: 'Random' },
  { to: '/history', label: 'History' },
  { to: '/settings', label: 'Settings' },
];

export default function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [genreOpen, setGenreOpen] = useState(false);
  const { searchOpen, searchQuery, setSearchQuery, toggleSearch, closeSearch } = useUiStore();
  const themeConfig = useThemeStore((s) => THEMES[s.currentThemeId] || THEMES.pirate);
  const genres = useLibraryStore((s) => s.genres);
  const searchRef = useRef<HTMLInputElement>(null);
  const genreRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();

  // Use passive scroll listener + skip setState when value unchanged
  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const shouldBeScrolled = window.scrollY > 20;
        setScrolled(prev => prev === shouldBeScrolled ? prev : shouldBeScrolled);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (searchOpen && searchRef.current) {
      searchRef.current.focus();
    }
  }, [searchOpen]);

  // Close menus on navigation
  useEffect(() => {
    setMobileMenuOpen(false);
    setGenreOpen(false);
  }, [location.pathname]);

  // Close genre dropdown on click outside
  useEffect(() => {
    if (!genreOpen) return;
    const handler = (e: MouseEvent) => {
      if (genreRef.current && !genreRef.current.contains(e.target as Node)) setGenreOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [genreOpen]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
      setMobileMenuOpen(false);
    }
  };

  return (
    <>
      <nav aria-label="Main navigation" style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        height: 'var(--nav-height)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 var(--row-padding)',
        zIndex: 100,
        transition: 'background-color 0.3s ease',
        background: scrolled || mobileMenuOpen
          ? 'var(--nav-bg-solid)'
          : 'var(--nav-bg-gradient)',
        backdropFilter: scrolled || mobileMenuOpen ? 'blur(10px)' : 'none',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '2rem' }}>
          <VTLink to="/" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {themeConfig.logoSrc ? (
              <img src={themeConfig.logoSrc} alt={themeConfig.brandName} width="36" height="36" style={{ objectFit: 'contain' }} />
            ) : themeConfig.logoEmoji ? (
              <span style={{ fontSize: '1.8rem', lineHeight: 1 }}>{themeConfig.logoEmoji}</span>
            ) : null}
            <span style={{
              fontFamily: 'var(--font-display)',
              fontSize: 'clamp(0.9rem, 2.5vw, 1.3rem)',
              fontWeight: 900,
              color: 'var(--accent)',
              letterSpacing: '1px',
              textShadow: '0 0 20px var(--accent-glow)',
            }}>
              {themeConfig.brandName}
            </span>
          </VTLink>

          {/* Desktop nav links */}
          <div className="nav-links-desktop" style={{ display: 'flex', gap: '1.2rem', alignItems: 'center' }}>
            {NAV_LINKS.map(link => (
              <VTLink
                key={link.to}
                to={link.to}
                aria-current={location.pathname === link.to ? 'page' : undefined}
                style={{
                  fontSize: '0.9rem',
                  fontWeight: location.pathname === link.to ? 600 : 400,
                  color: location.pathname === link.to ? 'var(--text-primary)' : 'var(--text-secondary)',
                  transition: 'color 0.2s ease',
                }}
              >
                {link.label}
              </VTLink>
            ))}

            {/* Genre dropdown */}
            {genres.length > 0 && (
              <div ref={genreRef} style={{ position: 'relative' }}>
                <button
                  onClick={() => setGenreOpen(!genreOpen)}
                  aria-expanded={genreOpen}
                  aria-haspopup="true"
                  style={{
                    fontSize: '0.9rem',
                    fontWeight: location.pathname.startsWith('/genre') ? 600 : 400,
                    color: location.pathname.startsWith('/genre') ? 'var(--text-primary)' : 'var(--text-secondary)',
                    transition: 'color 0.2s ease',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  Genres
                  <svg
                    width="12" height="12" viewBox="0 0 24 24"
                    fill="none" stroke="currentColor" strokeWidth="2.5"
                    style={{
                      transition: 'transform 0.2s',
                      transform: genreOpen ? 'rotate(180deg)' : 'none',
                    }}
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>

                <AnimatePresence>
                  {genreOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -8, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -8, scale: 0.95 }}
                      transition={{ duration: 0.15 }}
                      role="menu"
                      style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        marginTop: 12,
                        background: 'var(--bg-primary-95)',
                        backdropFilter: 'blur(16px)',
                        border: '1px solid rgba(255,255,255,0.12)',
                        borderRadius: 'var(--radius-md)',
                        padding: '6px',
                        display: 'grid',
                        gridTemplateColumns: 'repeat(2, 1fr)',
                        gap: '2px',
                        minWidth: 280,
                        maxHeight: '70vh',
                        overflowY: 'auto',
                        zIndex: 200,
                        boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                      }}
                    >
                      {[...genres].sort().map(genre => {
                        const active = location.pathname === `/genre/${encodeURIComponent(genre)}`;
                        return (
                          <VTLink
                            key={genre}
                            to={`/genre/${encodeURIComponent(genre)}`}
                            role="menuitem"
                            onClick={() => setGenreOpen(false)}
                            style={{
                              fontSize: '0.82rem',
                              padding: '8px 12px',
                              borderRadius: 'var(--radius-sm)',
                              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                              fontWeight: active ? 600 : 400,
                              background: active ? 'rgba(255,255,255,0.1)' : 'transparent',
                              transition: 'background 0.15s, color 0.15s',
                              whiteSpace: 'nowrap',
                            }}
                            onMouseEnter={e => { if (!active) e.currentTarget.style.background = 'rgba(255,255,255,0.06)'; }}
                            onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent'; }}
                          >
                            {genre}
                          </VTLink>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          {/* Search */}
          <form onSubmit={handleSearch} style={{ display: 'flex', alignItems: 'center' }}>
            <AnimatePresence>
              {searchOpen && (
                <motion.input
                  ref={searchRef}
                  initial={{ width: 0, opacity: 0 }}
                  animate={{ width: 'clamp(120px, 30vw, 250px)', opacity: 1 }}
                  exit={{ width: 0, opacity: 0 }}
                  transition={{ duration: 0.3, ease: 'easeInOut' }}
                  type="text"
                  placeholder="Titles, genres..."
                  aria-label="Search movies and TV shows"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  onBlur={() => { if (!searchQuery) closeSearch(); }}
                  style={{
                    background: 'rgba(0,0,0,0.7)',
                    border: '1px solid rgba(255,255,255,0.3)',
                    color: 'var(--text-primary)',
                    padding: '8px 12px',
                    fontSize: '0.9rem',
                    outline: 'none',
                    borderRadius: 'var(--radius-sm)',
                  }}
                />
              )}
            </AnimatePresence>
            <button
              type="button"
              onClick={toggleSearch}
              aria-label="Search"
              style={{ padding: '8px', fontSize: '1.2rem', opacity: 0.8 }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
            </button>
          </form>

          {/* Theme selector */}
          <ThemeSelector />

          {/* Hamburger button — hidden on desktop via CSS */}
          <button
            className="nav-hamburger"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            style={{
              display: 'none', // shown via CSS on mobile
              alignItems: 'center',
              justifyContent: 'center',
              padding: '8px',
              flexDirection: 'column',
              gap: '4px',
            }}
          >
            <span style={{
              display: 'block', width: 22, height: 2,
              background: 'var(--text-primary)',
              borderRadius: 1,
              transition: 'transform 0.3s, opacity 0.3s',
              transform: mobileMenuOpen ? 'rotate(45deg) translate(4px, 4px)' : 'none',
            }} />
            <span style={{
              display: 'block', width: 22, height: 2,
              background: 'var(--text-primary)',
              borderRadius: 1,
              transition: 'opacity 0.3s',
              opacity: mobileMenuOpen ? 0 : 1,
            }} />
            <span style={{
              display: 'block', width: 22, height: 2,
              background: 'var(--text-primary)',
              borderRadius: 1,
              transition: 'transform 0.3s, opacity 0.3s',
              transform: mobileMenuOpen ? 'rotate(-45deg) translate(4px, -4px)' : 'none',
            }} />
          </button>
        </div>
      </nav>

      {/* Mobile dropdown menu */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            className="nav-mobile-menu"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
            style={{
              position: 'fixed',
              top: 'var(--nav-height)',
              left: 0,
              right: 0,
              zIndex: 99,
              background: 'var(--bg-primary-97)',
              backdropFilter: 'blur(10px)',
              display: 'flex',
              flexDirection: 'column',
              padding: '1rem var(--row-padding)',
              gap: '0.2rem',
              borderBottom: '1px solid rgba(255,255,255,0.08)',
            }}
          >
            {NAV_LINKS.map(link => (
              <VTLink
                key={link.to}
                to={link.to}
                aria-current={location.pathname === link.to ? 'page' : undefined}
                style={{
                  fontSize: '1.1rem',
                  fontWeight: location.pathname === link.to ? 700 : 400,
                  color: location.pathname === link.to ? 'var(--accent)' : 'var(--text-primary)',
                  padding: '12px 8px',
                  borderRadius: 'var(--radius-sm)',
                  transition: 'background 0.2s',
                }}
              >
                {link.label}
              </VTLink>
            ))}
            {/* Genre links in mobile menu */}
            {genres.length > 0 && (
              <>
                <div style={{
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  color: 'var(--text-muted)',
                  textTransform: 'uppercase',
                  letterSpacing: '1px',
                  padding: '12px 8px 4px',
                  marginTop: '4px',
                  borderTop: '1px solid rgba(255,255,255,0.08)',
                }}>
                  Genres
                </div>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, 1fr)',
                  gap: '2px',
                }}>
                  {[...genres].sort().map(genre => (
                    <VTLink
                      key={genre}
                      to={`/genre/${encodeURIComponent(genre)}`}
                      style={{
                        fontSize: '0.95rem',
                        fontWeight: location.pathname === `/genre/${encodeURIComponent(genre)}` ? 700 : 400,
                        color: location.pathname === `/genre/${encodeURIComponent(genre)}` ? 'var(--accent)' : 'var(--text-primary)',
                        padding: '8px 8px',
                        borderRadius: 'var(--radius-sm)',
                        transition: 'background 0.2s',
                      }}
                    >
                      {genre}
                    </VTLink>
                  ))}
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
