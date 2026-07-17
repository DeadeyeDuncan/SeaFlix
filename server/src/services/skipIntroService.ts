import fs from 'fs';
import path from 'path';
import { config } from '../config.js';
import { atomicWriteSync } from '../utils/atomicWrite.js';

interface SkipConfig {
  introDuration: number;
  outroDuration?: number;
}

class SkipIntroService {
  private configPath: string;
  private configs: Map<string, SkipConfig> = new Map();

  constructor() {
    this.configPath = path.join(config.dataDir, 'skip-intros.json');
    this.load();
  }

  private load() {
    try {
      const raw = fs.readFileSync(this.configPath, 'utf-8');
      const data = JSON.parse(raw);
      for (const [id, cfg] of Object.entries(data)) {
        this.configs.set(id, cfg as SkipConfig);
      }
    } catch {}
  }

  private save() {
    const obj: Record<string, SkipConfig> = {};
    for (const [id, cfg] of this.configs) obj[id] = cfg;
    atomicWriteSync(this.configPath, JSON.stringify(obj, null, 2));
  }

  getSkipConfig(showId: string): SkipConfig | null {
    return this.configs.get(showId) || null;
  }

  setSkipConfig(showId: string, cfg: SkipConfig): void {
    this.configs.set(showId, cfg);
    this.save();
  }
}

export const skipIntroService = new SkipIntroService();
