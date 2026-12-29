import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Bot,
  CalendarDays,
  Check,
  CircleAlert,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Unplug,
  Waves
} from 'lucide-react';
import type {
  AsrConfig,
  AsrDraft,
  AsrPreset,
  GeneralConfig,
  LlmConfig,
  LlmDraft,
  LlmPreset,
  LocalModelOption,
  PublicSettings,
  SettingsPatch,
  TeamsConfig,
  TestResult
} from '../../shared/types';
import { ASR_PRESETS, LLM_PRESETS, getAsrPreset, getLlmPreset } from '../../shared/defaults';
import { api, errorText } from '../lib/api';
import { useApp } from '../lib/app-context';

interface KeyState {
  llmKey: string;
  asrKey: string;
  clearLlm: boolean;
  clearAsr: boolean;
}

type LlmForm = LlmConfig & { availableModels: LocalModelOption[] };
type AsrForm = AsrConfig & { availableModels: LocalModelOption[] };

const LANGUAGES = [
  { value: 'zh', label: '中文（普通话）' },
  { value: 'auto', label: '自动识别' },
  { value: 'en', label: 'English' },
  { value: 'yue', label: '粤语' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' }
];

const SEGMENT_OPTIONS = [2, 3, 5, 10, 15];

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (next: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`switch ${checked ? 'switch-on' : ''}`} onClick={() => onChange(!checked)}>
      <span className="switch-knob" />
    </button>
  );
}

export function SettingsPage() {
  const { settings, refreshSettings, refreshMeetings, notify } = useApp();
  const location = useLocation();
  const hydratedRef = useRef(false);

  const [llm, setLlm] = useState<LlmForm>({ preset: 'deepseek', baseUrl: '', model: '', availableModels: [] });
  const [asr, setAsr] = useState<AsrForm>({ preset: 'openai', baseUrl: '', model: '', language: 'zh', availableModels: [] });
  const [teams, setTeams] = useState<TeamsConfig>({ msClientId: '', msTenantId: 'common', icsUrl: '' });
  const [general, setGeneral] = useState<GeneralConfig>({ displayName: '我（本机）', segmentSeconds: 3, autoGenerateMinutes: true, recordingConsent: false });
  const [keys, setKeys] = useState<KeyState>({ llmKey: '', asrKey: '', clearLlm: false, clearAsr: false });
  const [showLlmKey, setShowLlmKey] = useState(false);
  const [showAsrKey, setShowAsrKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importingModels, setImportingModels] = useState(false);
  const [importingAsrModels, setImportingAsrModels] = useState(false);
  const [testing, setTesting] = useState<'llm' | 'asr' | null>(null);
  const [testResults, setTestResults] = useState<{ llm?: TestResult; asr?: TestResult }>({});
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const hydrate = (next: PublicSettings) => {
    setLlm({
      preset: next.llm.preset,
      baseUrl: next.llm.baseUrl,
      model: next.llm.model,
      availableModels: next.llm.availableModels ?? []
    });
    setAsr({
      preset: next.asr.preset,
      baseUrl: next.asr.baseUrl,
      model: next.asr.model,
      language: next.asr.language,
      availableModels: next.asr.availableModels ?? []
    });
    setTeams({ msClientId: next.teams.msClientId, msTenantId: next.teams.msTenantId || 'common', icsUrl: next.teams.icsUrl });
    setGeneral({
      displayName: next.general.displayName,
      segmentSeconds: next.general.segmentSeconds,
      autoGenerateMinutes: next.general.autoGenerateMinutes,
      recordingConsent: next.general.recordingConsent === true
    });
    setKeys({ llmKey: '', asrKey: '', clearLlm: false, clearAsr: false });
  };

  useEffect(() => {
    if (settings && !hydratedRef.current) {
      hydratedRef.current = true;
      hydrate(settings);
    }
  }, [settings]);

  useEffect(() => {
    if (location.hash !== '#teams') return;
    const timer = window.setTimeout(() => {
      document.getElementById('teams')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [location.hash, settings]);

  if (!settings) return null;

  const asrLocal = asr.preset === 'local';
  const isGateway = llm.preset === 'gateway';
  const isAsrGateway = asr.preset === 'gateway';

  const importLocalModels = async (silent = false): Promise<boolean> => {
    setImportingModels(true);
    try {
      const updated = await api.settings.importLocalModels();
      setLlm({
        preset: 'gateway',
        baseUrl: updated.llm.baseUrl,
        model: updated.llm.model,
        availableModels: updated.llm.availableModels ?? []
      });
      setKeys((previous) => ({ ...previous, llmKey: '', clearLlm: false }));
      setTestResults((previous) => ({ ...previous, llm: undefined }));
      await refreshSettings();
      if (!silent) notify(`已导入 ${updated.llm.availableModels.length} 个模型`, 'success');
      return true;
    } catch (error) {
      notify(errorText(error), 'error');
      return false;
    } finally {
      setImportingModels(false);
    }
  };

  const changeLlmPreset = (preset: LlmPreset) => {
    setTestResults((previous) => ({ ...previous, llm: undefined }));
    if (preset === 'gateway') {
      const previous = { ...llm };
      setLlm((current) => ({ ...current, preset: 'gateway' }));
      void importLocalModels(true).then((ok) => {
        if (!ok) setLlm(previous);
      });
      return;
    }
    const def = getLlmPreset(preset);
    setLlm({
      preset,
      baseUrl: preset === 'custom' ? llm.baseUrl : def.baseUrl,
      model: preset === 'custom' ? llm.model : def.model,
      availableModels: []
    });
  };

  const importLocalAsrModels = async (silent = false): Promise<boolean> => {
    setImportingAsrModels(true);
    try {
      const updated = await api.settings.importLocalAsrModels();
      setAsr({
        preset: 'gateway',
        baseUrl: updated.asr.baseUrl,
        model: updated.asr.model,
        language: updated.asr.language,
        availableModels: updated.asr.availableModels ?? []
      });
      setKeys((previous) => ({ ...previous, asrKey: '', clearAsr: false }));
      setTestResults((previous) => ({ ...previous, asr: undefined }));
      await refreshSettings();
      if (!silent) notify(`已导入 ${updated.asr.availableModels.length} 个语音模型`, 'success');
      return true;
    } catch (error) {
      notify(errorText(error), 'error');
      return false;
    } finally {
      setImportingAsrModels(false);
    }
  };

  const changeAsrPreset = (preset: AsrPreset) => {
    setTestResults((previous) => ({ ...previous, asr: undefined }));
    if (preset === 'gateway') {
      const previous = { ...asr };
      setAsr((current) => ({ ...current, preset: 'gateway' }));
      void importLocalAsrModels(true).then((ok) => {
        if (!ok) setAsr(previous);
      });
      return;
    }
    const def = getAsrPreset(preset);
    setAsr((previous) => ({
      preset,
      baseUrl: preset === 'custom' ? previous.baseUrl : def.baseUrl,
      model: preset === 'custom' ? previous.model : preset === 'local' ? (previous.model && previous.preset === 'local' ? previous.model : def.model) : def.model,
      language: previous.language,
      availableModels: []
    }));
  };

  const buildPayload = (): SettingsPatch => ({
    llm: {
      preset: llm.preset,
      baseUrl: llm.baseUrl.trim(),
      model: llm.model.trim(),
      ...(keys.llmKey.trim() ? { apiKey: keys.llmKey.trim() } : keys.clearLlm ? { clearApiKey: true } : {})
    },
    asr: {
      preset: asr.preset,
      baseUrl: asrLocal ? '' : asr.baseUrl.trim(),
      model: asr.model.trim(),
      language: asr.language,
      ...(keys.asrKey.trim() ? { apiKey: keys.asrKey.trim() } : keys.clearAsr ? { clearApiKey: true } : {})
    },
    teams: {
      msClientId: teams.msClientId.trim(),
      msTenantId: teams.msTenantId.trim() || 'common',
      icsUrl: teams.icsUrl.trim()
    },
    general: {
      displayName: general.displayName.trim() || '我（本机）',
      segmentSeconds: general.segmentSeconds,
      autoGenerateMinutes: general.autoGenerateMinutes,
      recordingConsent: general.recordingConsent
    }
  });

  const saveSettings = async (silent = false): Promise<PublicSettings | null> => {
    setSaving(true);
    try {
      const updated = await api.settings.update(buildPayload());
      hydrate(updated);
      await refreshSettings();
      if (!silent) notify('设置已保存', 'success');
      return updated;
    } catch (error) {
      notify(errorText(error), 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const testLlmConnection = async () => {
    if (isGateway && !llm.model.trim()) {
      setTestResults((previous) => ({ ...previous, llm: { ok: false, message: '请先导入模型' } }));
      return;
    }
    setTesting('llm');
    setTestResults((previous) => ({ ...previous, llm: undefined }));
    try {
      const draft: LlmDraft = {
        preset: llm.preset,
        baseUrl: llm.baseUrl,
        model: llm.model,
        apiKey: isGateway ? undefined : keys.llmKey.trim() || undefined
      };
      const result = await api.settings.testLlm(draft);
      setTestResults((previous) => ({ ...previous, llm: result }));
    } catch (error) {
      setTestResults((previous) => ({ ...previous, llm: { ok: false, message: errorText(error) } }));
    } finally {
      setTesting(null);
    }
  };

  const testAsrConnection = async () => {
    if (isAsrGateway && !asr.model.trim()) {
      setTestResults((previous) => ({ ...previous, asr: { ok: false, message: '请先导入模型' } }));
      return;
    }
    setTesting('asr');
    setTestResults((previous) => ({ ...previous, asr: undefined }));
    try {
      const draft: AsrDraft = {
        preset: asr.preset,
        baseUrl: asrLocal ? '' : asr.baseUrl,
        model: asr.model,
        language: asr.language,
        apiKey: isAsrGateway ? undefined : keys.asrKey.trim() || undefined
      };
      const result = await api.settings.testAsr(draft);
      setTestResults((previous) => ({ ...previous, asr: result }));
    } catch (error) {
      setTestResults((previous) => ({ ...previous, asr: { ok: false, message: errorText(error) } }));
    } finally {
      setTesting(null);
    }
  };

  const syncCalendarNow = async (): Promise<void> => {
    setSyncing(true);
    try {
      const result = await api.calendar.sync();
      await refreshMeetings();
      if (result.warnings.length > 0) {
        notify(result.warnings[0], 'info');
      } else {
        notify(`同步完成：新增 ${result.added} 场，更新 ${result.updated} 场`, 'success');
      }
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      setSyncing(false);
    }
  };

  const connectGraph = async () => {
    if (!teams.msClientId.trim()) {
      notify('请先填写应用 ID', 'error');
      return;
    }
    const saved = await saveSettings(true);
    if (!saved) return;
    setConnecting(true);
    try {
      const result = await api.graph.connect();
      if (!result.ok) {
        notify(result.message || '连接失败', 'error');
        return;
      }
      await refreshSettings();
      notify(result.message || '已连接', 'success');
      await syncCalendarNow();
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      setConnecting(false);
    }
  };

  const disconnectGraph = async () => {
    setConnecting(true);
    try {
      await api.graph.disconnect();
      await refreshSettings();
      notify('已断开连接', 'success');
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      setConnecting(false);
    }
  };

  const syncIcs = async () => {
    if (!teams.icsUrl.trim()) {
      notify('请先填写 ICS 地址', 'error');
      return;
    }
    const saved = await saveSettings(true);
    if (!saved) return;
    setSyncing(true);
    try {
      const result = await api.calendar.sync();
      await refreshMeetings();
      if (result.warnings.length > 0) notify(result.warnings[0], 'error');
      else notify(`同步完成：新增 ${result.added} 场，更新 ${result.updated} 场`, 'success');
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      setSyncing(false);
    }
  };

  const copyRedirectUri = async () => {
    try {
      await navigator.clipboard.writeText(settings.teams.msRedirectUri);
      notify('已复制', 'success');
    } catch {
      notify('复制失败', 'error');
    }
  };

  const openDocs = () => {
    void api.app.openExternal('https://github.com/MagicTokenKing/TeMates/blob/main/docs/teams-integration.md');
  };

  return (
    <div className="page settings-page">
      <header className="page-head">
        <div>
          <h1>设置</h1>
          <p className="page-subtitle">配置转写、纪要与 Teams 日历。</p>
        </div>
        <div className="head-actions">
          <span className="settings-save-note">
            <ShieldCheck size={14} /> 密钥已加密
          </span>
          <button type="button" className="btn btn-primary" onClick={() => void saveSettings(false)} disabled={saving}>
            {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </header>

      {/* 01 AI minutes */}
      <section className="card settings-card">
        <div className="settings-intro">
          <div className="settings-index">01</div>
          <h2>AI 会议纪要</h2>
          <p>整理会议要点、决议与待办。</p>
          <div className={`ready-pill ${settings.llm.hasApiKey || llm.preset === 'ollama' ? 'is-ready' : 'is-off'}`}>
            <Sparkles size={13} />
            {settings.llm.hasApiKey || llm.preset === 'ollama' ? '已配置' : '基础模式'}
          </div>
        </div>
        <div className="settings-body">
          <div className="form-grid form-grid-2">
            <label className="field">
              <span className="field-label">服务商</span>
              <select className="select" value={llm.preset} onChange={(event) => changeLlmPreset(event.target.value as LlmPreset)}>
                {LLM_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </label>
            {isGateway ? (
              <label className="field">
                <span className="field-label">
                  可用模型
                  <span className={`key-state ${llm.availableModels.length > 0 ? 'is-set' : ''}`}>{llm.availableModels.length} 个</span>
                </span>
                <select
                  className="select"
                  value={llm.model}
                  onChange={(event) => setLlm({ ...llm, model: event.target.value })}
                  disabled={llm.availableModels.length === 0 || importingModels}
                >
                  {llm.availableModels.length === 0 && <option value="">尚未导入模型</option>}
                  {llm.availableModels.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="field">
                <span className="field-label">模型名称</span>
                <input className="input" value={llm.model} onChange={(event) => setLlm({ ...llm, model: event.target.value })} placeholder="模型名称" />
              </label>
            )}
          </div>

          {isGateway ? (
            <div className="gateway-row">
              <span className="field-hint">从本机配置导入可用模型。</span>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => void importLocalModels(false)} disabled={importingModels || saving}>
                {importingModels ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
                {importingModels ? '导入中…' : '导入模型'}
              </button>
            </div>
          ) : (
            <>
              <label className="field">
                <span className="field-label">Base URL</span>
                <input
                  className="input"
                  value={llm.baseUrl}
                  onChange={(event) => setLlm({ ...llm, baseUrl: event.target.value })}
                  placeholder="服务地址"
                  spellCheck={false}
                />
              </label>
              {llm.preset !== 'ollama' ? (
                <label className="field">
                  <span className="field-label">
                    API Key
                    <span className={`key-state ${settings.llm.hasApiKey && !keys.clearLlm ? 'is-set' : ''}`}>
                      <KeyRound size={11} />
                      {settings.llm.hasApiKey && !keys.clearLlm ? '已保存' : keys.clearLlm ? '保存后清除' : '未设置'}
                    </span>
                  </span>
                  <div className="key-input-row">
                    <div className="input-with-icon">
                      <input
                        className="input"
                        type={showLlmKey ? 'text' : 'password'}
                        value={keys.llmKey}
                        onChange={(event) => setKeys({ ...keys, llmKey: event.target.value, clearLlm: false })}
                        placeholder={settings.llm.hasApiKey ? '已保存，留空不变' : '粘贴 API Key'}
                        autoComplete="off"
                        spellCheck={false}
                      />
                      <button type="button" className="input-icon-btn" onClick={() => setShowLlmKey((value) => !value)} aria-label={showLlmKey ? '隐藏密钥' : '显示密钥'}>
                        {showLlmKey ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                    {settings.llm.hasApiKey && !keys.clearLlm && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setKeys({ ...keys, llmKey: '', clearLlm: true })}>
                        清除
                      </button>
                    )}
                    {keys.clearLlm && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setKeys({ ...keys, clearLlm: false })}>
                        撤销
                      </button>
                    )}
                  </div>
                </label>
              ) : (
                <div className="notice notice-soft">
                  <Bot size={16} />
                  <span>
                    无需 API Key，请先运行 <code>ollama pull {llm.model || 'qwen2.5:7b'}</code>。
                  </span>
                </div>
              )}
            </>
          )}

          <div className="test-row">
            <button type="button" className="btn btn-outline btn-sm" onClick={testLlmConnection} disabled={testing !== null || importingModels}>
              {testing === 'llm' ? <Loader2 size={15} className="spin" /> : <Waves size={15} />}
              {testing === 'llm' ? '测试中…' : '测试连接'}
            </button>
            {testResults.llm && (
              <span className={`test-result ${testResults.llm.ok ? 'is-ok' : 'is-fail'}`}>
                {testResults.llm.ok ? <Check size={14} /> : <CircleAlert size={14} />}
                {testResults.llm.message}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* 02 ASR */}
      <section className="card settings-card">
        <div className="settings-intro">
          <div className="settings-index">02</div>
          <h2>语音转写</h2>
          <p>把录音转成带时间戳的文字稿。</p>
          <div className={`ready-pill ${settings.asr.hasApiKey || asrLocal ? 'is-ready' : 'is-off'}`}>
            <Waves size={13} />
            {settings.asr.hasApiKey || asrLocal ? '已配置' : '未配置'}
          </div>
        </div>
        <div className="settings-body">
          <div className="form-grid form-grid-2">
            <label className="field">
              <span className="field-label">转写服务</span>
              <select className="select" value={asr.preset} onChange={(event) => changeAsrPreset(event.target.value as AsrPreset)}>
                {ASR_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </label>
            {isAsrGateway ? (
              <label className="field">
                <span className="field-label">
                  可用模型
                  <span className={`key-state ${asr.availableModels.length > 0 ? 'is-set' : ''}`}>{asr.availableModels.length} 个</span>
                </span>
                <select
                  className="select"
                  value={asr.model}
                  onChange={(event) => setAsr({ ...asr, model: event.target.value })}
                  disabled={asr.availableModels.length === 0 || importingAsrModels}
                >
                  {asr.availableModels.length === 0 && <option value="">尚未导入模型</option>}
                  {asr.availableModels.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="field">
                <span className="field-label">{asrLocal ? 'Whisper 模型' : '模型名称'}</span>
                <input
                  className="input"
                  value={asr.model}
                  onChange={(event) => setAsr({ ...asr, model: event.target.value })}
                  placeholder={asrLocal ? 'small' : '模型名称'}
                />
              </label>
            )}
          </div>
          <div className="form-grid form-grid-2">
            {!asrLocal && !isAsrGateway && (
              <label className="field">
                <span className="field-label">Base URL</span>
                <input
                  className="input"
                  value={asr.baseUrl}
                  onChange={(event) => setAsr({ ...asr, baseUrl: event.target.value })}
                  placeholder="https://api.openai.com/v1"
                  spellCheck={false}
                />
              </label>
            )}
            <label className="field">
              <span className="field-label">识别语言</span>
              <select className="select" value={asr.language} onChange={(event) => setAsr({ ...asr, language: event.target.value })}>
                {LANGUAGES.map((language) => (
                  <option key={language.value} value={language.value}>
                    {language.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {isAsrGateway ? (
            <div className="gateway-row">
              <span className="field-hint">从本机配置导入可用语音模型。</span>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => void importLocalAsrModels(false)} disabled={importingAsrModels || saving}>
                {importingAsrModels ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
                {importingAsrModels ? '导入中…' : '导入模型'}
              </button>
            </div>
          ) : !asrLocal ? (
            <label className="field">
              <span className="field-label">
                API Key
                <span className={`key-state ${settings.asr.hasApiKey && !keys.clearAsr ? 'is-set' : ''}`}>
                  <KeyRound size={11} />
                  {settings.asr.hasApiKey && !keys.clearAsr ? '已保存' : keys.clearAsr ? '保存后清除' : '未设置'}
                </span>
              </span>
              <div className="key-input-row">
                <div className="input-with-icon">
                  <input
                    className="input"
                    type={showAsrKey ? 'text' : 'password'}
                    value={keys.asrKey}
                    onChange={(event) => setKeys({ ...keys, asrKey: event.target.value, clearAsr: false })}
                    placeholder={settings.asr.hasApiKey ? '已保存，留空不变' : '粘贴 API Key'}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button type="button" className="input-icon-btn" onClick={() => setShowAsrKey((value) => !value)} aria-label={showAsrKey ? '隐藏密钥' : '显示密钥'}>
                    {showAsrKey ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {settings.asr.hasApiKey && !keys.clearAsr && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setKeys({ ...keys, asrKey: '', clearAsr: true })}>
                    清除
                  </button>
                )}
                {keys.clearAsr && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setKeys({ ...keys, clearAsr: false })}>
                    撤销
                  </button>
                )}
              </div>
            </label>
          ) : (
            <div className="notice notice-soft">
              <Waves size={16} />
              <span>
                需安装 <code>faster-whisper</code>；首次转写会自动下载模型。
              </span>
            </div>
          )}
          <div className="test-row">
            <button type="button" className="btn btn-outline btn-sm" onClick={testAsrConnection} disabled={testing !== null || importingAsrModels}>
              {testing === 'asr' ? <Loader2 size={15} className="spin" /> : <Waves size={15} />}
              {testing === 'asr' ? '测试中…' : '测试连接'}
            </button>
            {testResults.asr && (
              <span className={`test-result ${testResults.asr.ok ? 'is-ok' : 'is-fail'}`}>
                {testResults.asr.ok ? <Check size={14} /> : <CircleAlert size={14} />}
                {testResults.asr.message}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* 03 Teams */}
      <section className="card settings-card" id="teams">
        <div className="settings-intro">
          <div className="settings-index">03</div>
          <h2>Microsoft Teams 日历</h2>
          <p>同步会议与 Teams 入会链接。</p>
          <div className={`ready-pill ${settings.teams.graphConnected || settings.teams.icsUrl ? 'is-ready' : 'is-off'}`}>
            <CalendarDays size={13} />
            {settings.teams.graphConnected ? 'Graph 已连接' : settings.teams.icsUrl ? 'ICS 已配置' : '未连接'}
          </div>
          <button type="button" className="link-btn settings-doc-link" onClick={openDocs}>
            配置教程 <ExternalLink size={13} />
          </button>
        </div>
        <div className="settings-body">
          <div className="integration-block">
            <div className="integration-head">
              <div>
                <h3>
                  <span className="integration-badge">推荐</span> Microsoft Graph
                </h3>
                <p>读取会议、参会人与 Teams 链接。</p>
              </div>
              <span className={`conn-status ${settings.teams.graphConnected ? 'is-connected' : ''}`}>
                <span className="conn-dot" />
                {settings.teams.graphConnected ? `已连接 · ${settings.teams.graphAccount || 'Microsoft 账户'}` : '未连接'}
              </span>
            </div>
            <div className="form-grid form-grid-2">
              <label className="field">
                <span className="field-label">应用（客户端）ID</span>
                <input
                  className="input"
                  value={teams.msClientId}
                  onChange={(event) => setTeams({ ...teams, msClientId: event.target.value })}
                  placeholder="应用 ID"
                  spellCheck={false}
                />
              </label>
              <label className="field">
                <span className="field-label">租户 ID</span>
                <input className="input" value={teams.msTenantId} onChange={(event) => setTeams({ ...teams, msTenantId: event.target.value })} placeholder="common" spellCheck={false} />
                <span className="field-hint">通常保持 common。</span>
              </label>
            </div>
            <div className="field">
              <span className="field-label">重定向 URI</span>
              <div className="copy-field">
                <code>{settings.teams.msRedirectUri}</code>
                <button type="button" className="btn btn-ghost btn-sm" onClick={copyRedirectUri}>
                  <Copy size={14} /> 复制
                </button>
              </div>
            </div>
            <div className="integration-actions">
              {settings.teams.graphConnected ? (
                <>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => void syncCalendarNow()} disabled={syncing || connecting}>
                    {syncing ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />} 同步日历
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm btn-danger-ghost" onClick={disconnectGraph} disabled={connecting || syncing}>
                    <Unplug size={15} /> 断开
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn-primary btn-sm" onClick={connectGraph} disabled={connecting || saving || syncing}>
                  {connecting ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />}
                  {connecting ? '等待浏览器授权…' : '连接 Microsoft 账户'}
                </button>
              )}
            </div>
          </div>

          <div className="integration-divider">
            <span>或使用日历订阅</span>
          </div>

          <div className="integration-block">
            <div className="integration-head">
              <div>
                <h3>Outlook ICS 订阅</h3>
                <p>只读同步日历中的会议与 Teams 链接。</p>
              </div>
            </div>
            <div className="key-input-row">
              <div className="input-with-icon input-with-icon-plain">
                <input
                  className="input"
                  value={teams.icsUrl}
                  onChange={(event) => setTeams({ ...teams, icsUrl: event.target.value })}
                  placeholder="ICS 订阅地址"
                  spellCheck={false}
                />
              </div>
              <button type="button" className="btn btn-outline btn-sm" onClick={syncIcs} disabled={syncing || saving || connecting}>
                {syncing ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
                {syncing ? '同步中…' : '保存并同步'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 04 General */}
      <section className="card settings-card">
        <div className="settings-intro">
          <div className="settings-index">04</div>
          <h2>通用与数据</h2>
          <p>本机发言人标签与数据目录。</p>
        </div>
        <div className="settings-body">
          <div className="form-grid form-grid-2">
            <label className="field">
              <span className="field-label">本机发言人称呼</span>
              <input className="input" value={general.displayName} onChange={(event) => setGeneral({ ...general, displayName: event.target.value })} placeholder="我（本机）" maxLength={30} />
            </label>
            <label className="field">
              <span className="field-label">实时转写分片</span>
              <select className="select" value={general.segmentSeconds} onChange={(event) => setGeneral({ ...general, segmentSeconds: Number(event.target.value) })}>
                {SEGMENT_OPTIONS.map((seconds) => (
                  <option key={seconds} value={seconds}>
                    {seconds} 秒
                  </option>
                ))}
              </select>
              <span className="field-hint">越小越快，请求更频繁。</span>
            </label>
          </div>

          <div className="toggle-row">
            <div>
              <strong>录制结束后自动生成纪要</strong>
              <span>关闭后需在会议详情手动生成。</span>
            </div>
            <Switch checked={general.autoGenerateMinutes} onChange={(next) => setGeneral({ ...general, autoGenerateMinutes: next })} label="录制结束后自动生成纪要" />
          </div>

          <div className="toggle-row">
            <div>
              <strong>已确认录制许可</strong>
              <span>确认后，开始录制直接进入录制。</span>
            </div>
            <Switch checked={general.recordingConsent} onChange={(next) => setGeneral({ ...general, recordingConsent: next })} label="已确认录制许可" />
          </div>

          <div className="field">
            <span className="field-label">本地数据目录</span>
            <div className="copy-field copy-field-path">
              <code>{settings.general.dataDir}</code>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void api.app.openDataDir()}>
                <FolderOpen size={14} /> 打开
              </button>
            </div>
            <span className="field-hint">包含设置、会议与录音，请勿分享。</span>
          </div>

          <div className="about-row">
            <div className="about-mark">
              <Database size={17} />
            </div>
            <div>
              <strong>TeMates v{settings.general.version}</strong>
              <span>MIT License · 数据仅存本机</span>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={openDocs}>
              <ExternalLink size={14} /> 使用文档
            </button>
          </div>
        </div>
      </section>

      <div className="settings-footnote">
        <ShieldCheck size={15} />
        <span>录音可能包含敏感信息，请遵守合规要求。</span>
      </div>
    </div>
  );
}
