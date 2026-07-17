import { create } from 'zustand';

interface UiState {
  searchQuery: string;
  searchOpen: boolean;
  setSearchQuery: (q: string) => void;
  toggleSearch: () => void;
  closeSearch: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  searchQuery: '',
  searchOpen: false,
  setSearchQuery: (q: string) => set({ searchQuery: q }),
  toggleSearch: () => set(state => ({ searchOpen: !state.searchOpen })),
  closeSearch: () => set({ searchOpen: false, searchQuery: '' }),
}));
