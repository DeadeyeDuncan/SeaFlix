import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { updateSettings } from '../api/settings';

type Step = 'welcome' | 'media' | 'enhancements' | 'done';
const STEPS: Step[] = ['welcome', 'media', 'enhancements', 'done'];

const pageVariants = {
  initial: { opacity: 0, x: 40 },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: -40 },
};

interface Props {
  onComplete: () => void;
}

export default function SetupWizard({ onComplete }: Props) {
  const [step, setStep] = useState<Step>('welcome');
  const [mediaRoot, setMediaRoot] = useState('');
  const [tmdbKey, setTmdbKey] = useState('');
  const [osApiKey, setOsApiKey] = useState('');
  const [osUsername, setOsUsername] = useState('');
  const [osPassword, setOsPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const stepIndex = STEPS.indexOf(step);

  const goNext = () => {
    const next = STEPS[stepIndex + 1];
    if (next) setStep(next);
  };

  const goBack = () => {
    const prev = STEPS[stepIndex - 1];
    if (prev) setStep(prev);
  };

  const handleFinish = async () => {
    setSaving(true);
    setError('');
    try {
      const payload: Record<string, unknown> = { mediaRoot };
      if (tmdbKey) payload.tmdb = { apiKey: tmdbKey };
      if (osApiKey || osUsername || osPassword) {
        payload.openSubtitles = {
          apiKey: osApiKey,
          username: osUsername,
          password: osPassword,
        };
      }
      await updateSettings(payload);
      setStep('done');
    } catch {
      setError('Failed to save settings. Is the server running?');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="setup-container">
      <div className="setup-card">
        <div className="setup-progress">
          {STEPS.map((s, i) => (
            <div key={s} className={`setup-progress-dot${i <= stepIndex ? ' active' : ''}`} />
          ))}
        </div>

        <AnimatePresence mode="wait">
          {step === 'welcome' && (
            <motion.div
              key="welcome"
              variants={pageVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={{ duration: 0.25 }}
              style={{ textAlign: 'center' }}
            >
              <h1 className="setup-heading" style={{ fontSize: '2.25rem', marginBottom: '0.75rem' }}>
                SeaFlix
              </h1>
              <p className="setup-subtext">
                Your personal media browser. Stream movies and TV shows from
                your local library with rich metadata, subtitles, and a
                cinema-quality interface.
              </p>
              <p className="setup-subtext" style={{ marginBottom: '2rem' }}>
                Let's get you set up in a few quick steps.
              </p>
              <button className="settings-button" onClick={goNext}>
                Get Started
              </button>
            </motion.div>
          )}

          {step === 'media' && (
            <motion.div
              key="media"
              variants={pageVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={{ duration: 0.25 }}
            >
              <h2 className="setup-heading">Media Library</h2>
              <p className="setup-subtext">Point SeaFlix to your media collection.</p>

              <div className="settings-section">
                <label className="settings-label" htmlFor="wizard-media-root">Media root folder</label>
                <input
                  id="wizard-media-root"
                  type="text"
                  value={mediaRoot}
                  onChange={(e) => setMediaRoot(e.target.value)}
                  placeholder="e.g. D:/Media or /mnt/media"
                  className="settings-input"
                  autoFocus
                />
                <p className="settings-helper">
                  Select a folder containing Movies and/or TV Shows subfolders
                </p>
              </div>

              <div className="setup-footer">
                <button className="settings-button secondary" onClick={goBack}>Back</button>
                <button
                  className="settings-button"
                  disabled={!mediaRoot.trim()}
                  onClick={goNext}
                >
                  Next
                </button>
              </div>
            </motion.div>
          )}

          {step === 'enhancements' && (
            <motion.div
              key="enhancements"
              variants={pageVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={{ duration: 0.25 }}
            >
              <h2 className="setup-heading">Optional Enhancements</h2>
              <p className="setup-subtext">
                Add API keys for richer metadata and subtitles. You can always
                configure these later in Settings.
              </p>

              <div className="settings-section">
                <h3 className="settings-section-title">TMDB</h3>
                <label className="settings-label" htmlFor="wizard-tmdb-key">API Key</label>
                <input
                  id="wizard-tmdb-key"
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
              </div>

              <div className="settings-section">
                <h3 className="settings-section-title">OpenSubtitles</h3>
                <label className="settings-label" htmlFor="wizard-os-apikey">API Key</label>
                <input
                  id="wizard-os-apikey"
                  type="text"
                  value={osApiKey}
                  onChange={(e) => setOsApiKey(e.target.value)}
                  placeholder="OpenSubtitles API key"
                  className="settings-input"
                />
                <label className="settings-label" htmlFor="wizard-os-username">Username</label>
                <input
                  id="wizard-os-username"
                  type="text"
                  value={osUsername}
                  onChange={(e) => setOsUsername(e.target.value)}
                  placeholder="Username"
                  className="settings-input"
                />
                <label className="settings-label" htmlFor="wizard-os-password">Password</label>
                <input
                  id="wizard-os-password"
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
              </div>

              {error && <p className="settings-status error" style={{ display: 'block' }}>{error}</p>}

              <div className="setup-footer">
                <button className="settings-button secondary" onClick={goBack}>Back</button>
                <button
                  className="settings-button"
                  disabled={saving}
                  onClick={handleFinish}
                >
                  {saving ? 'Saving...' : 'Finish Setup'}
                </button>
              </div>
            </motion.div>
          )}

          {step === 'done' && (
            <motion.div
              key="done"
              variants={pageVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={{ duration: 0.25 }}
              style={{ textAlign: 'center' }}
            >
              <h1 className="setup-heading" style={{ fontSize: '2rem' }}>You're All Set!</h1>
              <p className="setup-subtext">
                SeaFlix is ready to go. Your library will be scanned
                automatically when you start browsing.
              </p>
              <button className="settings-button" onClick={onComplete}>
                Start Browsing
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
