import fs from 'fs';
import path from 'path';

/**
 * Atomic write: writes to a temp file then renames.
 * Prevents JSON corruption if the process crashes mid-write.
 */
export function atomicWriteSync(filePath: string, data: string): void {
  const tmp = filePath + '.tmp';
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, filePath);
}

/**
 * Async atomic write: writes to a temp file then renames.
 */
export async function atomicWriteAsync(filePath: string, data: string): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmp = filePath + '.tmp';
  await fs.promises.writeFile(tmp, data);
  await fs.promises.rename(tmp, filePath);
}
