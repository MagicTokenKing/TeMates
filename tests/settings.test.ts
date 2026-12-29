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
import { SettingsService } from '../electron/services/settings';

const codec: SecretCodec = {
  secure: true,
  encrypt: (plain) => (plain ? `enc:${Buffer.from(plain, 'utf8').toString('base64')}` : ''),
  decrypt: (cipher) => (cipher.startsWith('enc:') ? Buffer.from(cipher.slice(4), 'base64').toString('utf8') : '')
};

describe('SettingsService', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temates-settings-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('starts with sane defaults and never exposes stored keys publicly', () => {
    const service = new SettingsService(dir, '1.0.0', codec);
    const initial = service.getPublic();
    expect(initial.llm.preset).toBe('deepseek');
    expect(initial.asr.preset).toBe('openai');
    expect(initial.llm.hasApiKey).toBe(false);
    expect(initial.teams.msRedirectUri).toBe('http://localhost:53682/callback');
    expect(initial.general.segmentSeconds).toBe(3);
    expect(JSON.stringify(initial)).not.toContain('apiKey"');

    service.update({ llm: { apiKey: 'sk-secret-llm' }, asr: { apiKey: 'sk-secret-asr' } });
    const after = service.getPublic();
    expect(after.llm.hasApiKey).toBe(true);
    expect(after.asr.hasApiKey).toBe(true);
    expect(JSON.stringify(after)).not.toContain('sk-secret');

    const stored = fs.readFileSync(path.join(dir, 'settings.json'), 'utf8');
    expect(stored).not.toContain('sk-secret');
    expect(stored).toContain('enc:');

    const runtime = service.getRuntime();
    expect(runtime.apiKey).toBe('sk-secret-llm');
    expect(runtime.asr.apiKey).toBe('sk-secret-asr');
  });

  it('keeps existing keys when apiKey is blank and supports explicit clearing', () => {
    const service = new SettingsService(dir, '1.0.0', codec);
    service.update({ llm: { apiKey: 'key-1' } });
    service.update({ llm: { model: 'deepseek-reasoner', apiKey: '' } });
    expect(service.getLlmRuntime().apiKey).toBe('key-1');
    expect(service.getPublic().llm.model).toBe('deepseek-reasoner');

    service.update({ llm: { clearApiKey: true } });
    expect(service.getPublic().llm.hasApiKey).toBe(false);
    expect(service.getLlmRuntime().apiKey).toBe('');
  });

  it('merges test drafts with stored secrets and config', () => {
    const service = new SettingsService(dir, '1.0.0', codec);
    service.update({ llm: { apiKey: 'stored-key' }, asr: { apiKey: 'stored-asr', language: 'zh' } });
    expect(service.getLlmRuntime({ model: 'draft-model', apiKey: '' })).toMatchObject({ model: 'draft-model', apiKey: 'stored-key' });
    expect(service.getLlmRuntime({ apiKey: 'draft-key' }).apiKey).toBe('draft-key');
    expect(service.getAsrRuntime({ preset: 'groq', model: 'whisper-large-v3-turbo' })).toMatchObject({
      preset: 'groq',
      apiKey: 'stored-asr',
      language: 'zh'
    });
  });

  it('clamps segment length and normalizes blank tenant/display name', () => {
    const service = new SettingsService(dir, '1.0.0', codec);
    service.update({ general: { segmentSeconds: 1, displayName: '  ' }, teams: { msTenantId: '   ' } });
    expect(service.getPublic().general.segmentSeconds).toBe(2);
    expect(service.getPublic().general.displayName).toBe('我（本机）');
    expect(service.getPublic().teams.msTenantId).toBe('common');
    service.update({ general: { segmentSeconds: 999 } });
    expect(service.getPublic().general.segmentSeconds).toBe(60);
  });

  it('persists settings across instances', () => {
    const first = new SettingsService(dir, '1.0.0', codec);
    first.update({ llm: { preset: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'persisted' }, general: { autoGenerateMinutes: false } });
    const second = new SettingsService(dir, '1.0.0', codec);
    expect(second.getPublic()).toMatchObject({
      llm: { preset: 'openai', model: 'gpt-4o-mini', hasApiKey: true },
      general: { autoGenerateMinutes: false }
    });
    expect(second.getLlmRuntime().apiKey).toBe('persisted');
  });
});

describe('recording consent flag', () => {
  it('defaults to false and persists across instances', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temates-consent-'));
    try {
      const service = new SettingsService(dir, '1.0.7', codec);
      expect(service.getPublic().general.recordingConsent).toBe(false);
      service.update({ general: { recordingConsent: true } });
      expect(service.getPublic().general.recordingConsent).toBe(true);
      expect(new SettingsService(dir, '1.0.7', codec).getPublic().general.recordingConsent).toBe(true);
      service.update({ general: { recordingConsent: false } });
      expect(service.getPublic().general.recordingConsent).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('fast live transcription defaults', () => {
  it('upgrades the old 15 s default but keeps an explicitly chosen value', () => {
    const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'temates-legacy-'));
    const customDir = fs.mkdtempSync(path.join(os.tmpdir(), 'temates-custom-'));
    try {
      fs.writeFileSync(path.join(legacyDir, 'settings.json'), JSON.stringify({ general: { segmentSeconds: 15 } }), 'utf8');
      expect(new SettingsService(legacyDir, '1.0.8', codec).getPublic().general.segmentSeconds).toBe(3);

      fs.writeFileSync(
        path.join(customDir, 'settings.json'),
        JSON.stringify({ general: { segmentSeconds: 15 }, flags: { segmentSecondsTouched: true } }),
        'utf8'
      );
      expect(new SettingsService(customDir, '1.0.8', codec).getPublic().general.segmentSeconds).toBe(15);

      const service = new SettingsService(customDir, '1.0.8', codec);
      service.update({ general: { segmentSeconds: 10 } });
      expect(service.getPublic().general.segmentSeconds).toBe(10);
      expect(new SettingsService(customDir, '1.0.8', codec).getPublic().general.segmentSeconds).toBe(10);
    } finally {
      fs.rmSync(legacyDir, { recursive: true, force: true });
      fs.rmSync(customDir, { recursive: true, force: true });
    }
  });
});
