import { create } from 'zustand';
import api from '../api/client';

export interface YouTubeVideo {
  id: string;
  title: string;
  videoId: string;
  thumbnail: string;
  published: string;
  channelName: string;
  description: string;
}

interface YouTubeState {
  videos: YouTubeVideo[];
  isLoading: boolean;
  fetchVideos: () => Promise<void>;
}

export const useYouTubeStore = create<YouTubeState>((set, get) => ({
  videos: [],
  isLoading: false,

  fetchVideos: async () => {
    if (get().videos.length > 0) return; // already loaded
    set({ isLoading: true });
    try {
      const { data } = await api.get('/youtube');
      set({ videos: data.videos, isLoading: false });
    } catch (err) {
      console.error('Failed to fetch YouTube videos:', err);
      set({ isLoading: false });
    }
  },
}));
