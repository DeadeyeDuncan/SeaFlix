import fs from 'fs';

/**
 * Lightweight data versioning for JSON persistence files.
 *
 * Saved format: `{ _version: N, data: T }`
 * Legacy files (no `_version`) are treated as version 0.
 * Migrations run sequentially: 0→1→2→...→current.
 */

/** A migration transforms data from version N to N+1. */
export type Migration = (data: any) => any;

export interface VersionedLoadOptions<T> {
  filePath: string;
  currentVersion: number;
  defaultValue: T;
  /** Map of version N → function that transforms data from vN to v(N+1). */
  migrations?: Record<number, Migration>;
}

/**
 * Load a versioned JSON file, applying migrations as needed.
 * Returns defaultValue if file missing or unparseable.
 */
export function loadVersioned<T>(opts: VersionedLoadOptions<T>): T {
  if (!fs.existsSync(opts.filePath)) return opts.defaultValue;

  let raw: any;
  try {
    raw = JSON.parse(fs.readFileSync(opts.filePath, 'utf-8'));
  } catch {
    return opts.defaultValue;
  }

  let version: number;
  let data: any;

  if (raw && typeof raw === 'object' && '_version' in raw) {
    version = raw._version;
    data = raw.data;
  } else {
    // Legacy unversioned file
    version = 0;
    data = raw;
  }

  // Run migrations sequentially
  while (version < opts.currentVersion) {
    const migrate = opts.migrations?.[version];
    if (migrate) {
      data = migrate(data);
    }
    version++;
  }

  return data as T;
}

/** Serialize data with a version marker for persistence. */
export function toVersionedJSON<T>(data: T, version: number): string {
  return JSON.stringify({ _version: version, data }, null, 2);
}
