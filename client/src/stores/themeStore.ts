import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface ThemeDefinition {
  id: string;
  name: string;
  brandName: string;
  logoSrc?: string;
  logoEmoji?: string;
  backgroundType: 'video' | 'css';
  backgroundVideoSrc?: string;
}

export const THEMES: Record<string, ThemeDefinition> = {
  pirate: {
    id: 'pirate',
    name: 'Pirate',
    brandName: 'SEAFLIX',
    logoSrc: '/pirate-flag.webp',
    backgroundType: 'video',
    backgroundVideoSrc: '/assets/Water.mp4',
  },
};

export const THEME_SWATCHES: Record<string, string[]> = {
  pirate: ['#0a0e17', '#111827', '#d4a531', '#e8e0d4'],
};

interface ThemeState {
  currentThemeId: string;
  setTheme: (id: string) => void;
  getThemeConfig: () => ThemeDefinition;
}

/** id must be a key of THEMES or 'pirate'. Unknown ids fall back to pirate. */
function applyThemeToDom(id: string) {
  if (id === 'pirate' || !THEMES[id]) {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = id;
  }
}

// Migrate old format (bare string) and apply saved theme before first paint
try {
  const raw = localStorage.getItem('seaflix-theme');
  if (raw) {
    let themeId: string | undefined;
    if (!raw.startsWith('{')) {
      // Old format: bare theme ID string
      themeId = raw;
      localStorage.setItem('seaflix-theme', JSON.stringify({
        state: { currentThemeId: raw },
        version: 0,
      }));
    } else {
      themeId = JSON.parse(raw)?.state?.currentThemeId;
    }
    if (themeId && THEMES[themeId]) {
      applyThemeToDom(themeId);
    } else if (themeId) {
      // Unknown theme (e.g. 'dprk' from old version) — fall back to pirate AND
      // rewrite the persisted state so Zustand's persist middleware doesn't
      // re-hydrate the unknown id back into the store.
      localStorage.setItem('seaflix-theme', JSON.stringify({
        state: { currentThemeId: 'pirate' },
        version: 0,
      }));
      applyThemeToDom('pirate');
    }
  }
} catch (err) {
  console.warn('[themeStore] hydration failed:', err);
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      currentThemeId: 'pirate',

      setTheme: (id: string) => {
        const targetId = THEMES[id] ? id : 'pirate';
        set({ currentThemeId: targetId });
        applyThemeToDom(targetId);
      },

      getThemeConfig: () => THEMES[get().currentThemeId] || THEMES.pirate,
    }),
    {
      name: 'seaflix-theme',
      partialize: (state) => ({ currentThemeId: state.currentThemeId }),
    }
  )
);
