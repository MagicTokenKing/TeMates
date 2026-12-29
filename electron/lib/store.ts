import fs from 'node:fs';
import path from 'node:path';

export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

export function newId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

/**
 * Small synchronous JSON file store with atomic writes. TeMates keeps at most
 * a few hundred meeting records, so synchronous I/O keeps mutations race-free
 * inside the Electron main process.
 */
export class JsonFile<T> {
  constructor(
    private readonly filePath: string,
    private readonly fallback: () => T
  ) {
    ensureDir(path.dirname(filePath));
  }

  exists(): boolean {
    return fs.existsSync(this.filePath);
  }

  read(): T {
    if (!fs.existsSync(this.filePath)) return this.fallback();
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      if (!raw.trim()) return this.fallback();
      return JSON.parse(raw) as T;
    } catch {
      // Keep the corrupt file for inspection instead of silently destroying it.
      try {
        fs.copyFileSync(this.filePath, `${this.filePath}.corrupt-${Date.now()}`);
      } catch {
        /* ignore backup failures */
      }
      return this.fallback();
    }
  }

  write(value: T): void {
    ensureDir(path.dirname(this.filePath));
    const temp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), 'utf8');
    try {
      fs.renameSync(temp, this.filePath);
    } catch {
      // Windows may reject rename-over-existing when antivirus holds a handle.
      fs.copyFileSync(temp, this.filePath);
      fs.unlinkSync(temp);
    }
  }
}
