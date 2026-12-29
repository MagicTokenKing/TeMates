import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: () => Buffer.alloc(0),
    decryptString: () => ''
  }
}));

import type { SecretCodec } from '../electron/lib/secrets';
import { cleanAsrModelName, cleanModelName, fetchLocalTranscriptionModels, importLocalModelsFromFile, parseModelSource } from '../electron/services/localModels';
import { SettingsService } from '../electron/services/settings';

const codec: SecretCodec = {
  secure: true,
  encrypt: (plain) => (plain ? `enc:${Buffer.from(plain, 'utf8').toString('base64')}` : ''),
  decrypt: (cipher) => (cipher.startsWith('enc:') ? Buffer.from(cipher.slice(4), 'base64').toString('utf8') : '')
};

const SOURCE = [
  {
    id: 'auto/deepseek-v4.1-flash',
    name: 'DeepSeek V4.1 Flash · routing group',
    vendor: 'magpie',
    url: 'http://127.0.0.1:3425/v1/chat/completions',
    apiKey: 'local-token'
  },
  {
    id: 'workbuddy/deepseek-v4.1-flash',
    name: 'DeepSeek V4.1 Flash · WorkBuddy',
    vendor: 'magpie',
    url: 'http://127.0.0.1:3425/v1/chat/completions',
    apiKey: 'local-token'
  },
  {
    id: 'auto/deepseek-v4.1-flash',
    name: 'duplicate should be ignored',
    vendor: 'magpie',
    url: 'http://127.0.0.1:3425/v1/chat/completions',
    apiKey: 'local-token'
  },
  {
    id: 'vendor/proxy-name',
    name: 'Model magpie 反代',
    vendor: 'magpie',
    url: 'http://127.0.0.1:3425/v1/chat/completions',
    apiKey: 'local-token'
  },
  {
    id: 'other/model',
    name: 'Other',
    vendor: 'Custom',
    url: 'https://api.example.com/v1',
    apiKey: 'other-key'
  }
];

describe('local model source import', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temates-models-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('extracts compatible models, normalizes the endpoint and cleans display names', () => {
    const imported = parseModelSource(SOURCE);
    expect(imported.baseUrl).toBe('http://127.0.0.1:3425/v1');
    expect(imported.apiKey).toBe('local-token');
    expect(imported.models.map((model) => model.id)).toEqual([
      'auto/deepseek-v4.1-flash',
      'workbuddy/deepseek-v4.1-flash',
      'vendor/proxy-name'
    ]);
    expect(imported.models[0].name).toBe('DeepSeek V4.1 Flash');
    expect(imported.models[1].name).toBe('DeepSeek V4.1 Flash · WorkBuddy');
    for (const model of imported.models) {
      expect(model.name).not.toMatch(/magpie|反代|routing group/i);
    }
  });

  it('picks the largest endpoint group when several are configured', () => {
    const imported = parseModelSource([
      { id: 'a', name: 'A', vendor: 'magpie', url: 'http://127.0.0.1:1111/v1/chat/completions', apiKey: 'k1' },
      { id: 'b', name: 'B', vendor: 'magpie', url: 'http://127.0.0.1:2222/v1/chat/completions', apiKey: 'k2' },
      { id: 'c', name: 'C', vendor: 'magpie', url: 'http://127.0.0.1:2222/v1/chat/completions', apiKey: 'k2' }
    ]);
    expect(imported.baseUrl).toBe('http://127.0.0.1:2222/v1');
    expect(imported.apiKey).toBe('k2');
    expect(imported.models.map((model) => model.id)).toEqual(['b', 'c']);
  });

  it('returns neutral errors for missing or unusable sources', () => {
    expect(() => importLocalModelsFromFile(path.join(dir, 'missing.json'))).toThrow('未找到可导入的本机模型配置');
    const emptyFile = path.join(dir, 'empty.json');
    fs.writeFileSync(emptyFile, JSON.stringify([{ id: 'x', vendor: 'Custom', url: 'https://example.com/v1', apiKey: 'k' }]));
    try {
      importLocalModelsFromFile(emptyFile);
      throw new Error('expected failure');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      expect(message).toBe('本机配置中没有可用的模型');
      expect(message).not.toMatch(/magpie|反代/i);
    }
  });

  it('cleans upstream wording from display names defensively', () => {
    expect(cleanModelName('GLM-5.3 · routing group', 'auto/glm-5.3')).toBe('GLM-5.3');
    expect(cleanModelName('Model magpie 反代', 'x')).toBe('Model');
    expect(cleanModelName('', 'fallback/id')).toBe('fallback/id');
  });
});

describe('SettingsService.importLocalModels', () => {
  let dir: string;
  let sourceFile: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temates-gateway-'));
    sourceFile = path.join(dir, 'models.json');
    fs.writeFileSync(sourceFile, JSON.stringify(SOURCE), 'utf8');
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('stores imported models, encrypts the key and switches the LLM preset', () => {
    const dataDir = path.join(dir, 'data');
    const service = new SettingsService(dataDir, '1.0.2', codec);
    const updated = service.importLocalModels(sourceFile);
    expect(updated.llm).toMatchObject({
      preset: 'gateway',
      baseUrl: 'http://127.0.0.1:3425/v1',
      model: 'auto/deepseek-v4.1-flash',
      hasApiKey: true
    });
    expect(updated.llm.availableModels).toHaveLength(3);
    expect(JSON.stringify(updated)).not.toContain('local-token');
    expect(service.getRuntime()).toMatchObject({
      preset: 'gateway',
      baseUrl: 'http://127.0.0.1:3425/v1',
      model: 'auto/deepseek-v4.1-flash',
      apiKey: 'local-token'
    });
    const stored = fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8');
    expect(stored).not.toContain('local-token');
    expect(stored).toContain('enc:');
  });

  it('keeps the selected model when still available and preserves the catalog on normal updates', () => {
    const dataDir = path.join(dir, 'data');
    const service = new SettingsService(dataDir, '1.0.2', codec);
    service.importLocalModels(sourceFile);
    service.update({ llm: { model: 'workbuddy/deepseek-v4.1-flash' } });
    expect(service.getPublic().llm.model).toBe('workbuddy/deepseek-v4.1-flash');

    const again = service.importLocalModels(sourceFile);
    expect(again.llm.model).toBe('workbuddy/deepseek-v4.1-flash');
    expect(again.llm.availableModels).toHaveLength(3);

    service.update({ llm: { preset: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' } });
    expect(service.getPublic().llm.availableModels).toHaveLength(3);

    const reloaded = new SettingsService(dataDir, '1.0.2', codec);
    expect(reloaded.getPublic().llm.availableModels).toHaveLength(3);
    expect(reloaded.getLlmRuntime({ preset: 'gateway', baseUrl: 'http://127.0.0.1:3425/v1', model: 'auto/deepseek-v4.1-flash' }).apiKey).toBe('local-token');
  });
});


describe('local speech model import', () => {
  let dir: string;
  let sourceFile: string;
  const speechPayload = {
    object: 'list',
    data: [
      { id: 'workbuddy/workbuddy-transcribe', name: 'WorkBuddy speech recognition', kind: 'transcription' },
      { id: 'workbuddy-ai/workbuddy-transcribe', name: 'WorkBuddy AI speech recognition', kind: 'transcription' },
      { id: 'codex/codex-transcribe', name: 'Dictation', kind: 'transcription' },
      { id: 'auto/glm-5.3', name: 'GLM-5.3', kind: 'chat' },
      { id: 'workbuddy/workbuddy-transcribe', name: 'duplicate', kind: 'transcription' }
    ]
  };
  const mockFetch = (payload: unknown, status = 200) => {
    const fn = vi.fn(async () => new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fn);
    return fn;
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temates-asr-models-'));
    sourceFile = path.join(dir, 'models.json');
    fs.writeFileSync(sourceFile, JSON.stringify(SOURCE), 'utf8');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('reads transcription models, filters other kinds and produces friendly neutral names', async () => {
    const fetchMock = mockFetch(speechPayload);
    const models = await fetchLocalTranscriptionModels('http://127.0.0.1:3425/v1/', 'local-token');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:3425/v1/models?kind=transcription',
      expect.objectContaining({ method: 'GET', headers: expect.objectContaining({ Authorization: 'Bearer local-token' }) })
    );
    expect(models).toEqual([
      { id: 'workbuddy/workbuddy-transcribe', name: '语音识别' },
      { id: 'workbuddy-ai/workbuddy-transcribe', name: '语音识别 · AI' },
      { id: 'codex/codex-transcribe', name: '语音听写' }
    ]);
    expect(cleanAsrModelName('WorkBuddy speech recognition', 'x')).toBe('语音识别');
    for (const model of models) expect(model.name).not.toMatch(/magpie|反代/i);
  });

  it('throws neutral errors when no speech models or service is unreachable', async () => {
    mockFetch({ data: [{ id: 'auto/glm-5.3', name: 'GLM-5.3', kind: 'chat' }] });
    await expect(fetchLocalTranscriptionModels('http://127.0.0.1:3425/v1', 'k')).rejects.toThrow('本机配置中没有可用的语音模型');
    mockFetch({ error: 'nope' }, 500);
    await expect(fetchLocalTranscriptionModels('http://127.0.0.1:3425/v1', 'k')).rejects.toThrow('无法读取本机语音模型列表');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNREFUSED'); }));
    await expect(fetchLocalTranscriptionModels('http://127.0.0.1:3425/v1', 'k')).rejects.toThrow('无法连接本机模型服务');
  });

  it('imports speech models into settings, encrypts the key and keeps a still-available choice', async () => {
    mockFetch(speechPayload);
    const dataDir = path.join(dir, 'data');
    const service = new SettingsService(dataDir, '1.0.3', codec);
    const updated = await service.importLocalAsrModels(sourceFile);
    expect(updated.asr).toMatchObject({
      preset: 'gateway',
      baseUrl: 'http://127.0.0.1:3425/v1',
      model: 'workbuddy/workbuddy-transcribe',
      language: 'zh',
      hasApiKey: true
    });
    expect(updated.asr.availableModels).toHaveLength(3);
    expect(JSON.stringify(updated)).not.toContain('local-token');
    expect(service.getAsrRuntime()).toMatchObject({
      preset: 'gateway',
      baseUrl: 'http://127.0.0.1:3425/v1',
      model: 'workbuddy/workbuddy-transcribe',
      apiKey: 'local-token',
      language: 'zh'
    });
    const stored = fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8');
    expect(stored).not.toContain('local-token');
    expect(stored).toContain('enc:');

    service.update({ asr: { model: 'codex/codex-transcribe' } });
    const again = await service.importLocalAsrModels(sourceFile);
    expect(again.asr.model).toBe('codex/codex-transcribe');
    expect(new SettingsService(dataDir, '1.0.3', codec).getPublic().asr.availableModels).toHaveLength(3);
  });
});
