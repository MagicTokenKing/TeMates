import type { TematesApi } from '../../shared/types';

export const api: TematesApi = window.temates;

/** Removes Electron's "Error invoking remote method ..." wrapper for user-facing messages. */
export function errorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '未知错误');
  return raw
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^(?:Uncaught\s+)?Error:\s*/i, '')
    .trim();
}
