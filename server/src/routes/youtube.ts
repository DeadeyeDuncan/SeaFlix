import { Router } from 'express';
import { fetchYouTubeVideos } from '../services/youtubeService.js';

export const youtubeRouter = Router();

youtubeRouter.get('/', async (_req, res) => {
  try {
    const videos = await fetchYouTubeVideos();
    res.json({ videos });
  } catch (err) {
    console.error('YouTube route error:', err);
    res.json({ videos: [] });
  }
});
