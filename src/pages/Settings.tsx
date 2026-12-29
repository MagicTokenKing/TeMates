import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Bot,
  CalendarDays,
  Check,
  CircleAlert,
  Copy,
  Database,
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
import type { AppInfo, AsrConfig, AsrDraft, AsrPreset, GeneralConfig, LlmConfig, LlmDraft, LlmPreset, PublicSettings, SettingsPatch, TeamsConfig, TestResult } from '../../shared/types';
import { ASR_PRESETS, LLM_PRESETS, getAsrPreset, getLlmPreset } from '../../shared/defaults';
import { api, errorText } from '../lib/api';
import { useApp } from '../lib/app-context';

interface KeyState {
  llmKey: string;
  asrKey: string;
  clearLlm: boolean;
  clearAsr: boolean;
}

const LANGUAGES = [
  { value: 'zh', label: '中文（普通话）' },
  { value: 'auto', label: '自动识别' },
  { value: 'en', label: 'English' },
  { value: 'yue', label: '粤语' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' }
];

const SEGMENT_OPTIONS = [10, 15, 20, 30];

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

  const [llm, setLlm] = useState<LlmConfig>({ preset: 'deepseek', baseUrl: '', model: '' });
  const [asr, setAsr] = useState<AsrConfig>({ preset: 'openai', baseUrl: '', model: '', language: 'zh' });
  const [teams, setTeams] = useState<TeamsConfig>({ msClientId: '', msTenantId: 'common', icsUrl: '' });
  const [general, setGeneral] = useState<GeneralConfig>({ displayName: '我（本机）', segmentSeconds: 15, autoGenerateMinutes: true });
  const [keys, setKeys] = useState<KeyState>({ llmKey: '', asrKey: '', clearLlm: false, clearAsr: false });
  const [showLlmKey, setShowLlmKey] = useState(false);
  const [showAsrKey, setShowAsrKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<'llm' | 'asr' | null>(null);
  const [testResults, setTestResults] = useState<{ llm?: TestResult; asr?: TestResult }>({});
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);

  const hydrate = (next: PublicSettings) => {
    setLlm({ preset: next.llm.preset, baseUrl: next.llm.baseUrl, model: next.llm.model });
    setAsr({ preset: next.asr.preset, baseUrl: next.asr.baseUrl, model: next.asr.model, language: next.asr.language });
    setTeams({ msClientId: next.teams.msClientId, msTenantId: next.teams.msTenantId || 'common', icsUrl: next.teams.icsUrl });
    setGeneral({ displayName: next.general.displayName, segmentSeconds: next.general.segmentSeconds, autoGenerateMinutes: next.general.autoGenerateMinutes });
    setKeys({ llmKey: '', asrKey: '', clearLlm: false, clearAsr: false });
  };

  useEffect(() => {
    if (settings && !hydratedRef.current) {
      hydratedRef.current = true;
      hydrate(settings);
    }
  }, [settings]);

  useEffect(() => {
    void api.app.getInfo().then(setAppInfo).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (location.hash !== '#teams') return;
    const timer = window.setTimeout(() => {
      document.getElementById('teams')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [location.hash, settings]);

  if (!settings) return null;

  const llmDef = getLlmPreset(llm.preset);
  const asrDef = getAsrPreset(asr.preset);
  const asrLocal = asr.preset === 'local';

  const changeLlmPreset = (preset: LlmPreset) => {
    const def = getLlmPreset(preset);
    setLlm((previous) => ({
      preset,
      baseUrl: preset === 'custom' ? previous.baseUrl : def.baseUrl,
      model: preset === 'custom' ? previous.model : def.model
    }));
    setTestResults((previous) => ({ ...previous, llm: undefined }));
  };

  const changeAsrPreset = (preset: AsrPreset) => {
    const def = getAsrPreset(preset);
    setAsr((previous) => ({
      preset,
      baseUrl: preset === 'custom' ? previous.baseUrl : def.baseUrl,
      model: preset === 'custom' ? previous.model : preset === 'local' ? previous.model && previous.preset === 'local' ? previous.model : def.model : def.model,
      language: previous.language
    }));
    setTestResults((previous) => ({ ...previous, asr: undefined }));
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
      autoGenerateMinutes: general.autoGenerateMinutes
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
    setTesting('llm');
    setTestResults((previous) => ({ ...previous, llm: undefined }));
    try {
      const draft: LlmDraft = { preset: llm.preset, baseUrl: llm.baseUrl, model: llm.model, apiKey: keys.llmKey.trim() || undefined };
      const result = await api.settings.testLlm(draft);
      setTestResults((previous) => ({ ...previous, llm: result }));
    } catch (error) {
      setTestResults((previous) => ({ ...previous, llm: { ok: false, message: errorText(error) } }));
    } finally {
      setTesting(null);
    }
  };

  const testAsrConnection = async () => {
    setTesting('asr');
    setTestResults((previous) => ({ ...previous, asr: undefined }));
    try {
      const draft: AsrDraft = {
        preset: asr.preset,
        baseUrl: asrLocal ? '' : asr.baseUrl,
        model: asr.model,
        language: asr.language,
        apiKey: keys.asrKey.trim() || undefined
      };
      const result = await api.settings.testAsr(draft);
      setTestResults((previous) => ({ ...previous, asr: result }));
    } catch (error) {
      setTestResults((previous) => ({ ...previous, asr: { ok: false, message: errorText(error) } }));
    } finally {
      setTesting(null);
    }
  };

  const syncCalendarNow = async (emptyAsSuccess = false): Promise<void> => {
    setSyncing(true);
    try {
      const result = await api.calendar.sync();
      await refreshMeetings();
      if (result.warnings.length > 0) {
        notify(`日历同步提醒：${result.warnings[0]}`, emptyAsSuccess ? 'error' : 'info');
      } else {
        notify(`日历同步完成：新增 ${result.added} 场，更新 ${result.updated} 场，共读取 ${result.total} 场会议`, 'success');
      }
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      setSyncing(false);
    }
  };

  const connectGraph = async () => {
    if (!teams.msClientId.trim()) {
      notify('请先填写 Azure 应用（客户端）ID', 'error');
      return;
    }
    const saved = await saveSettings(true);
    if (!saved) return;
    setConnecting(true);
    try {
      const result = await api.graph.connect();
      if (!result.ok) {
        notify(result.message || '连接 Microsoft 账户失败', 'error');
        return;
      }
      await refreshSettings();
      notify(result.message || 'Microsoft 账户已连接', 'success');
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
      notify('已断开 Microsoft 账户，已同步的会议仍保留在本地', 'success');
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      setConnecting(false);
    }
  };

  const syncIcs = async () => {
    if (!teams.icsUrl.trim()) {
      notify('请先填写 Outlook ICS 订阅地址', 'error');
      return;
    }
    const saved = await saveSettings(true);
    if (!saved) return;
    setSyncing(true);
    try {
      const result = await api.calendar.sync();
      await refreshMeetings();
      if (result.warnings.length > 0) notify(result.warnings[0], 'error');
      else notify(`日历同步完成：新增 ${result.added} 场，更新 ${result.updated} 场，共读取 ${result.total} 场会议`, 'success');
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      setSyncing(false);
    }
  };

  const copyRedirectUri = async () => {
    try {
      await navigator.clipboard.writeText(settings.teams.msRedirectUri);
      notify('重定向 URI 已复制', 'success');
    } catch {
      notify('复制失败，请手动选择复制', 'error');
    }
  };

  const openDocs = () => {
    void api.app.openExternal('https://github.com/MagicTokenKing/TeMates/blob/main/docs/teams-integration.md');
  };

  return (
    <div className="page settings-page">
      <header className="page-head">
        <div>
          <div className="eyebrow">PREFERENCES / 设置</div>
          <h1>设置</h1>
          <p className="page-subtitle">配置语音转写、AI 纪要与 Microsoft Teams 日历；密钥仅加密保存在这台电脑上。</p>
        </div>
        <div className="head-actions">
          <span className="settings-save-note">
            <ShieldCheck size={14} /> 由系统凭据加密保存
          </span>
          <button type="button" className="btn btn-primary" onClick={() => void saveSettings(false)} disabled={saving}>
            {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
            {saving ? '正在保存…' : '保存设置'}
          </button>
        </div>
      </header>

      {/* 01 AI minutes */}
      <section className="card settings-card">
        <div className="settings-intro">
          <div className="settings-index">01</div>
          <h2>AI 会议纪要</h2>
          <p>把逐字转写整理成概览、要点、决议、待办与风险。兼容所有 OpenAI Chat Completions 接口。</p>
          <div className={`ready-pill ${settings.llm.hasApiKey || llm.preset === 'ollama' ? 'is-ready' : 'is-off'}`}>
            <Sparkles size={13} />
            {settings.llm.hasApiKey || llm.preset === 'ollama' ? '已配置' : '未配置 · 使用基础提取'}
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
            <label className="field">
              <span className="field-label">模型名称</span>
              <input className="input" value={llm.model} onChange={(event) => setLlm({ ...llm, model: event.target.value })} placeholder="例如：deepseek-chat" />
            </label>
          </div>
          <label className="field">
            <span className="field-label">Base URL</span>
            <input
              className="input"
              value={llm.baseUrl}
              onChange={(event) => setLlm({ ...llm, baseUrl: event.target.value })}
              placeholder="https://api.deepseek.com/v1"
              spellCheck={false}
            />
            <span className="field-hint">{llmDef.hint}</span>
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
                    placeholder={settings.llm.hasApiKey ? '已安全保存，留空保持不变' : '粘贴 API Key'}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button type="button" className="input-icon-btn" onClick={() => setShowLlmKey((value) => !value)} aria-label={showLlmKey ? '隐藏 API Key' : '显示 API Key'}>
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
              <span>本机 Ollama 不需要 API Key。请先启动 Ollama 并执行 <code>ollama pull {llm.model || 'qwen2.5:7b'}</code>。</span>
            </div>
          )}
          <div className="test-row">
            <button type="button" className="btn btn-outline btn-sm" onClick={testLlmConnection} disabled={testing !== null}>
              {testing === 'llm' ? <Loader2 size={15} className="spin" /> : <Waves size={15} />}
              {testing === 'llm' ? '正在测试…' : '测试连接'}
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
          <p>把 WebM / Opus 录音转成带时间戳的文字稿。云端接口按分片实时转写，本机模式离线运行。</p>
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
            <label className="field">
              <span className="field-label">{asrLocal ? 'Whisper 模型' : '模型名称'}</span>
              <input
                className="input"
                value={asr.model}
                onChange={(event) => setAsr({ ...asr, model: event.target.value })}
                placeholder={asrLocal ? 'tiny / base / small / medium' : '例如：gpt-4o-mini-transcribe'}
              />
            </label>
          </div>
          <div className="form-grid form-grid-2">
            {!asrLocal && (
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
          <p className="field-hint settings-hint">{asrDef.hint}</p>
          {!asrLocal ? (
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
                    placeholder={settings.asr.hasApiKey ? '已安全保存，留空保持不变' : '粘贴 API Key'}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button type="button" className="input-icon-btn" onClick={() => setShowAsrKey((value) => !value)} aria-label={showAsrKey ? '隐藏 API Key' : '显示 API Key'}>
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
              <div>
                <strong>离线转写需要 Python 依赖</strong>
                <span>
                  在 Python 环境中执行 <code>pip install faster-whisper</code>，并确保 <code>python</code> 命令可用；也可设置环境变量 <code>TEMATES_PYTHON</code> 指向已安装的 python.exe。首次转写会自动下载所选模型。
                </span>
              </div>
            </div>
          )}
          <div className="test-row">
            <button type="button" className="btn btn-outline btn-sm" onClick={testAsrConnection} disabled={testing !== null}>
              {testing === 'asr' ? <Loader2 size={15} className="spin" /> : <Waves size={15} />}
              {testing === 'asr' ? '正在测试…' : '测试连接'}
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
          <p>把 Teams 会议自动同步进 TeMates，一键打开入会链接并进入录音室。两种方式任选其一。</p>
          <div className={`ready-pill ${settings.teams.graphConnected || settings.teams.icsUrl ? 'is-ready' : 'is-off'}`}>
            <CalendarDays size={13} />
            {settings.teams.graphConnected ? 'Graph 已连接' : settings.teams.icsUrl ? 'ICS 已配置' : '未连接'}
          </div>
          <button type="button" className="link-btn settings-doc-link" onClick={openDocs}>
            查看 Teams 集成配置教程 <ExternalLink size={13} />
          </button>
        </div>
        <div className="settings-body">
          <div className="integration-block">
            <div className="integration-head">
              <div>
                <h3>
                  <span className="integration-badge">推荐</span> Microsoft Graph 日历
                </h3>
                <p>读取 Outlook / Teams 日历中的会议、参会人与 Teams 入会链接，支持个人与工作账户。</p>
              </div>
              <span className={`conn-status ${settings.teams.graphConnected ? 'is-connected' : ''}`}>
                <span className="conn-dot" />
                {settings.teams.graphConnected ? `已连接 · ${settings.teams.graphAccount || 'Microsoft 账户'}` : '未连接'}
              </span>
            </div>
            <div className="form-grid form-grid-2">
              <label className="field">
                <span className="field-label">Azure 应用（客户端）ID</span>
                <input
                  className="input"
                  value={teams.msClientId}
                  onChange={(event) => setTeams({ ...teams, msClientId: event.target.value })}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  spellCheck={false}
                />
              </label>
              <label className="field">
                <span className="field-label">租户 ID</span>
                <input className="input" value={teams.msTenantId} onChange={(event) => setTeams({ ...teams, msTenantId: event.target.value })} placeholder="common" spellCheck={false} />
                <span className="field-hint">多数情况保留 <code>common</code>；仅限单位账户时可填租户 ID 或 <code>organizations</code>。</span>
              </label>
            </div>
            <div className="field">
              <span className="field-label">重定向 URI（在 Azure 应用中登记完全一致的地址）</span>
              <div className="copy-field">
                <code>{settings.teams.msRedirectUri}</code>
                <button type="button" className="btn btn-ghost btn-sm" onClick={copyRedirectUri}>
                  <Copy size={14} /> 复制
                </button>
              </div>
            </div>
            <div className="integration-steps">
              <span><strong>1</strong> 在 Azure 门户注册应用，账户类型选“任何组织目录中的账户和个人 Microsoft 账户”</span>
              <span><strong>2</strong> 添加移动和桌面应用程序平台，重定向 URI 填上方地址，允许公共客户端流</span>
              <span><strong>3</strong> 委托权限添加 <code>User.Read</code>、<code>Calendars.Read</code>、<code>offline_access</code>，然后回到这里连接</span>
            </div>
            <div className="integration-actions">
              {settings.teams.graphConnected ? (
                <>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => void syncCalendarNow()} disabled={syncing || connecting}>
                    {syncing ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />} 立即同步日历
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm btn-danger-ghost" onClick={disconnectGraph} disabled={connecting || syncing}>
                    <Unplug size={15} /> 断开连接
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn-primary btn-sm" onClick={connectGraph} disabled={connecting || saving || syncing}>
                  {connecting ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />}
                  {connecting ? '等待浏览器中完成 Microsoft 登录…' : '连接 Microsoft 账户'}
                </button>
              )}
              <span className="integration-note">连接会打开系统浏览器；授权码只在本机回环地址接收，不会经过第三方服务器。</span>
            </div>
          </div>

          <div className="integration-divider">
            <span>或者，无需 Azure 应用</span>
          </div>

          <div className="integration-block">
            <div className="integration-head">
              <div>
                <h3>Outlook ICS 日历订阅</h3>
                <p>粘贴 Outlook 网页版“发布日历”生成的 ICS 链接，只读同步会议与 Teams 入会链接。</p>
              </div>
            </div>
            <div className="key-input-row">
              <div className="input-with-icon input-with-icon-plain">
                <input
                  className="input"
                  value={teams.icsUrl}
                  onChange={(event) => setTeams({ ...teams, icsUrl: event.target.value })}
                  placeholder="https://outlook.office365.com/owa/calendar/.../calendar.ics"
                  spellCheck={false}
                />
              </div>
              <button type="button" className="btn btn-outline btn-sm" onClick={syncIcs} disabled={syncing || saving || connecting}>
                {syncing ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
                {syncing ? '同步中…' : '保存并同步'}
              </button>
            </div>
            <p className="field-hint">
              获取方式：Outlook 网页版 → 设置 → 日历 → 共享日历 → 发布日历 → 选择“可查看全部详细信息”的 ICS 链接。ICS 同步不包含已在 TeMates 中录制过的会议修改。
            </p>
          </div>
        </div>
      </section>

      {/* 04 General */}
      <section className="card settings-card">
        <div className="settings-intro">
          <div className="settings-index">04</div>
          <h2>通用与数据</h2>
          <p>录音分轨标签、自动处理方式与本地数据位置。TeMates 没有云端账户系统，所有会议数据都保存在本机。</p>
        </div>
        <div className="settings-body">
          <div className="form-grid form-grid-2">
            <label className="field">
              <span className="field-label">本机发言人称呼</span>
              <input className="input" value={general.displayName} onChange={(event) => setGeneral({ ...general, displayName: event.target.value })} placeholder="我（本机）" maxLength={30} />
              <span className="field-hint">本机麦克风轨道的转写片段会使用这个标签，例如填写你的姓名。</span>
            </label>
            <label className="field">
              <span className="field-label">实时转写分片长度</span>
              <select className="select" value={general.segmentSeconds} onChange={(event) => setGeneral({ ...general, segmentSeconds: Number(event.target.value) })}>
                {SEGMENT_OPTIONS.map((seconds) => (
                  <option key={seconds} value={seconds}>
                    {seconds} 秒
                  </option>
                ))}
              </select>
              <span className="field-hint">更短的字幕更及时，但转写请求更频繁；下次开始录制时生效。</span>
            </label>
          </div>

          <div className="toggle-row">
            <div>
              <strong>录制结束后自动生成纪要</strong>
              <span>关闭后，录音结束只完成转写，需要到会议详情中手动点击“生成会议纪要”。</span>
            </div>
            <Switch checked={general.autoGenerateMinutes} onChange={(next) => setGeneral({ ...general, autoGenerateMinutes: next })} label="录制结束后自动生成纪要" />
          </div>

          <div className="field">
            <span className="field-label">本地数据目录</span>
            <div className="copy-field copy-field-path">
              <code>{settings.general.dataDir}</code>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void api.app.openDataDir()}>
                <FolderOpen size={14} /> 打开目录
              </button>
            </div>
            <span className="field-hint">包含 settings.json、meetings.json 与 recordings/。API Key 经系统凭据加密后保存；请勿把该目录上传或分享给他人。</span>
          </div>

          <div className="about-row">
            <div className="about-mark">
              <Database size={17} />
            </div>
            <div>
              <strong>TeMates v{settings.general.version}</strong>
              <span>
                MIT License · Electron {appInfo?.electron ?? '—'} · {appInfo?.platform ?? '—'} · 数据与密钥均保存在本机
              </span>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={openDocs}>
              <ExternalLink size={14} /> 使用文档
            </button>
          </div>
        </div>
      </section>

      <div className="settings-footnote">
        <ShieldCheck size={15} />
        <span>提醒：会议录音与转写可能包含敏感信息。请遵守公司合规与所在地法律，并仅将录音用于已获授权的用途。</span>
      </div>
    </div>
  );
}
