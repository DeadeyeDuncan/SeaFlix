import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { fetchSettings, updateSettings, type AppSettings } from '../api/settings';

declare const __APP_VERSION__: string;

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

function StatusMessage({ status }: { status: SaveStatus }) {
  if (status === 'saved') {
    return <span className="settings-status success">Settings saved</span>;
  }
  if (status === 'error') {
    return <span className="settings-status error">Failed to save</span>;
  }
  return null;
}

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [mediaRoot, setMediaRoot] = useState('');
  const [tmdbKey, setTmdbKey] = useState('');
  const [osApiKey, setOsApiKey] = useState('');
  const [osUsername, setOsUsername] = useState('');
  const [osPassword, setOsPassword] = useState('');

  const [mediaStatus, setMediaStatus] = useState<SaveStatus>('idle');
  const [tmdbStatus, setTmdbStatus] = useState<SaveStatus>('idle');
  const [osStatus, setOsStatus] = useState<SaveStatus>('idle');

  const [updateStatus, setUpdateStatus] = useState<string>('');

  useEffect(() => {
    fetchSettings()
      .then((s) => {
        setMediaRoot(s.mediaRoot || '');
        setTmdbKey(s.tmdb?.apiKey || '');
        setOsApiKey(s.openSubtitles?.apiKey || '');
        setOsUsername(s.openSubtitles?.username || '');
        setOsPassword(s.openSubtitles?.password || '');
        setLoading(false);
      })
      .catch(() => {
        setError('Failed to load settings.');
        setLoading(false);
      });
  }, []);

  const clearStatus = (setter: (s: SaveStatus) => void) => {
    setTimeout(() => setter('idle'), 3000);
  };

  const saveSection = async (
    payload: Partial<AppSettings>,
    setter: (s: SaveStatus) => void,
  ) => {
    setter('saving');
    try {
      await updateSettings(payload);
      setter('saved');
      clearStatus(setter);
    } catch {
      setter('error');
      clearStatus(setter);
    }
  };

  async function checkForUpdates() {
    setUpdateStatus('Checking...');
    try {
      const res = await fetch('https://api.github.com/repos/OWNER/seaflix/releases/latest');
      if (!res.ok) {
        setUpdateStatus('Could not check for updates');
        return;
      }
      const release = await res.json();
      const latest = release.tag_name.replace(/^v/, '');
      const current = __APP_VERSION__;
      setUpdateStatus(
        latest !== current
          ? `New version available: v${latest}`
          : 'You are on the latest version',
      );
    } catch {
      setUpdateStatus('Could not check for updates');
    }
  }

  return (
    <div
      className="page"
      style={{
        padding: 'calc(var(--nav-height) + 2rem) var(--row-padding) 4rem',
        maxWidth: 720,
        margin: '0 auto',
      }}
    >
      <motion.h1
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        style={{ fontSize: '2rem', fontWeight: 700, marginBottom: '2rem' }}
      >
        Settings
      </motion.h1>

      {error && (
        <div className="settings-status error" style={{ display: 'block', textAlign: 'center', padding: '2rem' }}>
          {error}
        </div>
      )}

      {loading && <p style={{ color: 'var(--text-secondary)' }}>Loading...</p>}

      {!loading && !error && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.1 }}>
          <div className="settings-section">
            <h2 className="settings-section-title">Media Library</h2>
            <label className="settings-label" htmlFor="media-root">Media root folder</label>
            <input
              id="media-root"
              type="text"
              value={mediaRoot}
              onChange={(e) => setMediaRoot(e.target.value)}
              placeholder="/path/to/media"
              className="settings-input"
            />
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <button
                className="settings-button"
                disabled={mediaStatus === 'saving'}
                onClick={() => saveSection({ mediaRoot }, setMediaStatus)}
              >
                {mediaStatus === 'saving' ? 'Saving...' : 'Save'}
              </button>
              <StatusMessage status={mediaStatus} />
            </div>
          </div>

          <div className="settings-section">
            <h2 className="settings-section-title">TMDB</h2>
            <label className="settings-label" htmlFor="tmdb-key">API Key</label>
            <input
              id="tmdb-key"
              type="text"
              value={tmdbKey}
              onChange={(e) => setTmdbKey(e.target.value)}
              placeholder="Enter your TMDB API key"
              className="settings-input"
            />
            <p className="settings-helper">
              Get a free key at{' '}
              <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener noreferrer">
                themoviedb.org
              </a>
            </p>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <button
                className="settings-button"
                disabled={tmdbStatus === 'saving'}
                onClick={() => saveSection({ tmdb: { apiKey: tmdbKey } }, setTmdbStatus)}
              >
                {tmdbStatus === 'saving' ? 'Saving...' : 'Save'}
              </button>
              <StatusMessage status={tmdbStatus} />
            </div>
          </div>

          <div className="settings-section">
            <h2 className="settings-section-title">OpenSubtitles</h2>
            <label className="settings-label" htmlFor="os-apikey">API Key</label>
            <input
              id="os-apikey"
              type="text"
              value={osApiKey}
              onChange={(e) => setOsApiKey(e.target.value)}
              placeholder="OpenSubtitles API key"
              className="settings-input"
            />
            <label className="settings-label" htmlFor="os-username">Username</label>
            <input
              id="os-username"
              type="text"
              value={osUsername}
              onChange={(e) => setOsUsername(e.target.value)}
              placeholder="Username"
              className="settings-input"
            />
            <label className="settings-label" htmlFor="os-password">Password</label>
            <input
              id="os-password"
              type="password"
              value={osPassword}
              onChange={(e) => setOsPassword(e.target.value)}
              placeholder="Password"
              className="settings-input"
            />
            <p className="settings-helper">
              Sign up at{' '}
              <a href="https://www.opensubtitles.com/" target="_blank" rel="noopener noreferrer">
                opensubtitles.com
              </a>
            </p>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <button
                className="settings-button"
                disabled={osStatus === 'saving'}
                onClick={() =>
                  saveSection(
                    { openSubtitles: { apiKey: osApiKey, username: osUsername, password: osPassword } },
                    setOsStatus,
                  )
                }
              >
                {osStatus === 'saving' ? 'Saving...' : 'Save'}
              </button>
              <StatusMessage status={osStatus} />
            </div>
          </div>

          <div className="settings-section">
            <h2 className="settings-section-title">About</h2>
            <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
              SeaFlix v{__APP_VERSION__}
            </p>
            <button className="settings-button secondary" onClick={checkForUpdates}>
              Check for Updates
            </button>
            {updateStatus && (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.75rem' }}>
                {updateStatus}
              </p>
            )}
          </div>
        </motion.div>
      )}
    </div>
  );
}
