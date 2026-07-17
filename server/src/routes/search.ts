import { Router } from 'express';
import { libraryService } from '../services/libraryService.js';

export const searchRouter = Router();

searchRouter.get('/', (req, res) => {
  const q = (req.query.q as string) || '';
  if (q.trim().length === 0) {
    return res.json([]);
  }

  const results = libraryService.search(q);
  res.json(results);
});
