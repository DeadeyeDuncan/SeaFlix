import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface SubtitleStyleState {
  fontSize: number;
  fontColor: string;
  bgOpacity: number;
  verticalOffsets: Record<string, number>; // per-media vertical offset in rem
  setFontSize: (size: number) => void;
  setFontColor: (color: string) => void;
  setBgOpacity: (opacity: number) => void;
  getVerticalOffset: (mediaId: string) => number;
  setVerticalOffset: (mediaId: string, offset: number) => void;
}

// Migrate old format (bare object without persist wrapper)
try {
  const raw = localStorage.getItem('seaflix-subtitle-style');
  if (raw) {
    const parsed = JSON.parse(raw);
    if (parsed && !('state' in parsed)) {
      localStorage.setItem('seaflix-subtitle-style', JSON.stringify({
        state: parsed,
        version: 0,
      }));
    }
  }
} catch {}

export const useSubtitleStyleStore = create<SubtitleStyleState>()(
  persist(
    (set, get) => ({
      fontSize: 100,
      fontColor: '#ffffff',
      bgOpacity: 0.5,
      verticalOffsets: {},

      setFontSize: (fontSize) => set({ fontSize }),
      setFontColor: (fontColor) => set({ fontColor }),
      setBgOpacity: (bgOpacity) => set({ bgOpacity }),
      getVerticalOffset: (mediaId) => get().verticalOffsets[mediaId] ?? 0,
      setVerticalOffset: (mediaId, offset) => {
        set({ verticalOffsets: { ...get().verticalOffsets, [mediaId]: offset } });
      },
    }),
    {
      name: 'seaflix-subtitle-style',
      partialize: (state) => ({
        fontSize: state.fontSize,
        fontColor: state.fontColor,
        bgOpacity: state.bgOpacity,
        verticalOffsets: state.verticalOffsets,
      }),
    }
  )
);
