import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LocalModelOption } from '../../shared/types';

export interface ImportedModelSource {
  baseUrl: string;
  apiKey: string;
  models: LocalModelOption[];
}

/**
 * Source file written by the desktop host on this machine. This module is the
 * only place that knows the upstream vendor marker; user-facing errors and
 * model names are kept neutral.
 */
const SOURCE_VENDOR = 'magpie';

export function defaultModelSourcePath(): string {
  if (process.env.TEMATES_MODELS_SOURCE) return path.resolve(process.env.TEMATES_MODELS_SOURCE);
  return path.join(os.homedir(), '.workbuddy', 'models.json');
}

function normalizeBaseUrl(raw: string): string | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    let pathname = url.pathname.replace(/\/+$/, '');
    if (/\/chat\/completions$/i.test(pathname)) pathname = pathname.slice(0, -'/chat/completions'.length);
    pathname = pathname.replace(/\/+$/, '');
    return `${url.origin}${pathname}`;
  } catch {
    return undefined;
  }
}

/** Keeps display names clean and free of upstream routing/proxy wording. */
export function cleanModelName(name: string, id: string): string {
  let text = (name || id).trim();
  text = text
    .replace(/\s*[·\-|]\s*routing group\s*$/i, '')
    .replace(/magpie|reverse\s*proxy|反代/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s·\-|]+|[\s·\-|]+$/g, '')
    .trim();
  return text || id;
}

/** Extracts the largest compatible model group (same endpoint + key) from a raw config. */
export function parseModelSource(raw: unknown): ImportedModelSource {
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { models?: unknown[] }).models)
      ? ((raw as { models: unknown[] }).models ?? [])
      : [];

  const groups = new Map<string, { apiKey: string; models: LocalModelOption[]; seen: Set<string> }>();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (String(record.vendor ?? '').toLowerCase() !== SOURCE_VENDOR) continue;
    const id = typeof record.id === 'string' ? record.id.trim() : '';
    const baseUrl = typeof record.url === 'string' ? normalizeBaseUrl(record.url) : undefined;
    const apiKey = typeof record.apiKey === 'string' ? record.apiKey.trim() : '';
    if (!id || !baseUrl || !apiKey) continue;
    let group = groups.get(baseUrl);
    if (!group) {
      group = { apiKey, models: [], seen: new Set<string>() };
      groups.set(baseUrl, group);
    }
    if (group.seen.has(id)) continue;
    group.seen.add(id);
    group.models.push({ id, name: cleanModelName(typeof record.name === 'string' ? record.name : '', id) });
  }

  const best = [...groups.entries()].sort((a, b) => b[1].models.length - a[1].models.length)[0];
  if (!best || best[1].models.length === 0) {
    throw new Error('本机配置中没有可用的模型');
  }
  return { baseUrl: best[0], apiKey: best[1].apiKey, models: best[1].models };
}

export function importLocalModelsFromFile(filePath: string = defaultModelSourcePath()): ImportedModelSource {
  if (!fs.existsSync(filePath)) {
    throw new Error('未找到可导入的本机模型配置');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  } catch {
    throw new Error('本机模型配置无法解析');
  }
  return parseModelSource(raw);
}
