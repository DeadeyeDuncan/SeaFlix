import { Router } from 'express';
import { getStatus } from '../services/scanStatusService.js';

export const scanStatusRouter = Router();

// Lightweight, poll-friendly: just returns the in-memory enrichment snapshot.
scanStatusRouter.get('/', (_req, res) => {
  res.json(getStatus());
});
