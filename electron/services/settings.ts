import path from 'node:path';
import { JsonFile } from '../lib/store';
import { createSecretCodec, type SecretCodec } from '../lib/secrets';
import { fetchLocalTranscriptionModels, importLocalModelsFromFile } from './localModels';
import {
  DEFAULT_ASR_PRESET,
  DEFAULT_LLM_PRESET,
  MS_REDIRECT_URI,
  getAsrPreset,
  getLlmPreset
} from '../../shared/defaults';
import type {
  AsrConfig,
  AsrDraft,
  GeneralConfig,
  LlmConfig,
  LlmDraft,
  LocalModelOption,
  PublicSettings,
  SettingsPatch,
  TeamsConfig
} from '../../shared/types';

export interface StoredSettings {
  llm: LlmConfig;
  asr: AsrConfig;
  teams: TeamsConfig;
  general: GeneralConfig;
  localModels: LocalModelOption[];
  localAsrModels: LocalModelOption[];
  flags: { segmentSecondsTouched: boolean };
  secrets: {
    llmApiKey: string;
    asrApiKey: string;
  };
}

export interface RuntimeAiConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  preset: string;
}

export interface RuntimeAsrConfig extends RuntimeAiConfig {
  language: string;
}

function defaultSettings(): StoredSettings {
  const llm = getLlmPreset(DEFAULT_LLM_PRESET);
  const asr = getAsrPreset(DEFAULT_ASR_PRESET);
  return {
    llm: { preset: DEFAULT_LLM_PRESET, baseUrl: llm.baseUrl, model: llm.model },
    asr: { preset: DEFAULT_ASR_PRESET, baseUrl: asr.baseUrl, model: asr.model, language: 'zh' },
    teams: { msClientId: '', msTenantId: 'common', icsUrl: '' },
    general: { displayName: '我（本机）', segmentSeconds: 3, autoGenerateMinutes: true, recordingConsent: false },
    flags: { segmentSecondsTouched: false },
    localModels: [],
    localAsrModels: [],
    secrets: { llmApiKey: '', asrApiKey: '' }
  };
}

function cleanString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

export class SettingsService {
  private readonly file: JsonFile<StoredSettings>;
  private readonly codec: SecretCodec;
  private data: StoredSettings;

  constructor(
    private readonly dataDir: string,
    private readonly version: string,
    codec?: SecretCodec
  ) {
    this.codec = codec ?? createSecretCodec();
    this.file = new JsonFile(path.join(dataDir, 'settings.json'), defaultSettings);
    const base = defaultSettings();
    const loaded = this.file.read();
    this.data = {
      llm: { ...base.llm, ...(loaded.llm ?? {}) },
      asr: { ...base.asr, ...(loaded.asr ?? {}) },
      teams: { ...base.teams, ...(loaded.teams ?? {}) },
      general: { ...base.general, ...(loaded.general ?? {}) },
      flags: { ...base.flags, ...(loaded.flags ?? {}) },
      localModels: Array.isArray(loaded.localModels)
        ? loaded.localModels.filter(
            (item): item is LocalModelOption => Boolean(item && typeof item.id === 'string' && typeof item.name === 'string')
          )
        : [],
      localAsrModels: Array.isArray(loaded.localAsrModels)
        ? loaded.localAsrModels.filter(
            (item): item is LocalModelOption => Boolean(item && typeof item.id === 'string' && typeof item.name === 'string')
          )
        : [],
      secrets: { ...base.secrets, ...(loaded.secrets ?? {}) }
    };
    if (!this.data.teams.msTenantId) this.data.teams.msTenantId = 'common';
    if (!Number.isFinite(this.data.general.segmentSeconds)) this.data.general.segmentSeconds = 3;
    this.data.general.segmentSeconds = Math.min(60, Math.max(2, Math.round(this.data.general.segmentSeconds)));
    // Installs that never customized the old 15 s default move to the new fast default.
    if (!this.data.flags.segmentSecondsTouched && this.data.general.segmentSeconds === 15) {
      this.data.general.segmentSeconds = 3;
    }
  }

  getDataDir(): string {
    return this.dataDir;
  }

  getPublic(graph?: { connected: boolean; account: string }): PublicSettings {
    return {
      llm: {
        ...this.data.llm,
        hasApiKey: Boolean(this.codec.decrypt(this.data.secrets.llmApiKey)),
        availableModels: this.data.localModels.map((model) => ({ ...model }))
      },
      asr: {
        ...this.data.asr,
        hasApiKey: Boolean(this.codec.decrypt(this.data.secrets.asrApiKey)),
        availableModels: this.data.localAsrModels.map((model) => ({ ...model }))
      },
      teams: {
        ...this.data.teams,
        msRedirectUri: MS_REDIRECT_URI,
        graphConnected: graph?.connected ?? false,
        graphAccount: graph?.account ?? ''
      },
      general: { ...this.data.general, dataDir: this.dataDir, version: this.version }
    };
  }

  update(patch: SettingsPatch): PublicSettings {
    const next: StoredSettings = {
      llm: { ...this.data.llm },
      asr: { ...this.data.asr },
      teams: { ...this.data.teams },
      general: { ...this.data.general },
      localModels: [...this.data.localModels],
      localAsrModels: [...this.data.localAsrModels],
      flags: { ...this.data.flags },
      secrets: { ...this.data.secrets }
    };

    if (patch.llm) {
      next.llm.preset = cleanString(patch.llm.preset, next.llm.preset) as LlmConfig['preset'];
      next.llm.baseUrl = cleanString(patch.llm.baseUrl, next.llm.baseUrl);
      next.llm.model = cleanString(patch.llm.model, next.llm.model);
      if (patch.llm.apiKey && patch.llm.apiKey.trim()) {
        next.secrets.llmApiKey = this.codec.encrypt(patch.llm.apiKey.trim());
      } else if (patch.llm.clearApiKey) {
        next.secrets.llmApiKey = '';
      }
    }

    if (patch.asr) {
      next.asr.preset = cleanString(patch.asr.preset, next.asr.preset) as AsrConfig['preset'];
      next.asr.baseUrl = cleanString(patch.asr.baseUrl, next.asr.baseUrl);
      next.asr.model = cleanString(patch.asr.model, next.asr.model);
      next.asr.language = cleanString(patch.asr.language, next.asr.language) || 'auto';
      if (patch.asr.apiKey && patch.asr.apiKey.trim()) {
        next.secrets.asrApiKey = this.codec.encrypt(patch.asr.apiKey.trim());
      } else if (patch.asr.clearApiKey) {
        next.secrets.asrApiKey = '';
      }
    }

    if (patch.teams) {
      next.teams.msClientId = cleanString(patch.teams.msClientId, next.teams.msClientId);
      next.teams.msTenantId = cleanString(patch.teams.msTenantId, next.teams.msTenantId) || 'common';
      next.teams.icsUrl = cleanString(patch.teams.icsUrl, next.teams.icsUrl);
    }

    if (patch.general) {
      next.general.displayName = cleanString(patch.general.displayName, next.general.displayName) || '我（本机）';
      if (typeof patch.general.segmentSeconds === 'number' && Number.isFinite(patch.general.segmentSeconds)) {
        next.general.segmentSeconds = Math.min(60, Math.max(2, Math.round(patch.general.segmentSeconds)));
        next.flags.segmentSecondsTouched = true;
      }
      if (typeof patch.general.autoGenerateMinutes === 'boolean') {
        next.general.autoGenerateMinutes = patch.general.autoGenerateMinutes;
      }
      if (typeof patch.general.recordingConsent === 'boolean') {
        next.general.recordingConsent = patch.general.recordingConsent;
      }
    }

    this.data = next;
    this.file.write(next);
    return this.getPublic();
  }

  /** Imports model entries from the local host config; no vendor wording is stored for display. */
  importLocalModels(sourcePath?: string): PublicSettings {
    const imported = importLocalModelsFromFile(sourcePath);
    const keepCurrent =
      this.data.llm.preset === 'gateway' && imported.models.some((model) => model.id === this.data.llm.model);
    const next: StoredSettings = {
      ...this.data,
      llm: {
        preset: 'gateway',
        baseUrl: imported.baseUrl,
        model: keepCurrent ? this.data.llm.model : imported.models[0].id
      },
      localModels: imported.models,
      secrets: { ...this.data.secrets, llmApiKey: this.codec.encrypt(imported.apiKey) }
    };
    this.data = next;
    this.file.write(next);
    return this.getPublic();
  }

  /** Imports speech-to-text models from the local model service; UI wording stays neutral. */
  async importLocalAsrModels(sourcePath?: string): Promise<PublicSettings> {
    const imported = importLocalModelsFromFile(sourcePath);
    const models = await fetchLocalTranscriptionModels(imported.baseUrl, imported.apiKey);
    const keepCurrent = this.data.asr.preset === 'gateway' && models.some((model) => model.id === this.data.asr.model);
    const next: StoredSettings = {
      ...this.data,
      asr: {
        preset: 'gateway',
        baseUrl: imported.baseUrl,
        model: keepCurrent ? this.data.asr.model : models[0].id,
        language: this.data.asr.language || 'zh'
      },
      localAsrModels: models,
      secrets: { ...this.data.secrets, asrApiKey: this.codec.encrypt(imported.apiKey) }
    };
    this.data = next;
    this.file.write(next);
    return this.getPublic();
  }

  getRuntime(): RuntimeAiConfig & { asr: RuntimeAsrConfig; general: GeneralConfig; teams: TeamsConfig } {
    return {
      baseUrl: this.data.llm.baseUrl,
      model: this.data.llm.model,
      apiKey: this.codec.decrypt(this.data.secrets.llmApiKey),
      preset: this.data.llm.preset,
      asr: this.getAsrRuntime(),
      general: { ...this.data.general },
      teams: { ...this.data.teams }
    };
  }

  getLlmRuntime(draft?: LlmDraft): RuntimeAiConfig {
    const preset = draft?.preset ?? this.data.llm.preset;
    const storedKey = this.codec.decrypt(this.data.secrets.llmApiKey);
    return {
      preset,
      baseUrl: (draft?.baseUrl ?? this.data.llm.baseUrl).trim(),
      model: (draft?.model ?? this.data.llm.model).trim(),
      apiKey: draft?.apiKey && draft.apiKey.trim() ? draft.apiKey.trim() : storedKey
    };
  }

  getAsrRuntime(draft?: AsrDraft): RuntimeAsrConfig {
    const preset = draft?.preset ?? this.data.asr.preset;
    const storedKey = this.codec.decrypt(this.data.secrets.asrApiKey);
    return {
      preset,
      baseUrl: (draft?.baseUrl ?? this.data.asr.baseUrl).trim(),
      model: (draft?.model ?? this.data.asr.model).trim(),
      language: (draft?.language ?? this.data.asr.language).trim(),
      apiKey: draft?.apiKey && draft.apiKey.trim() ? draft.apiKey.trim() : storedKey
    };
  }
}
