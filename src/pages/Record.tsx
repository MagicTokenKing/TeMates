import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AudioLines,
  Check,
  ChevronDown,
  CircleAlert,
  ExternalLink,
  Info,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  Pause,
  Play,
  Radio,
  ShieldCheck,
  Sparkles,
  Square,
  TriangleAlert,
  Video
} from 'lucide-react';
import type { Meeting, TranscriptSegment } from '../../shared/types';
import { formatClock, formatFullDate, formatLongToday, formatTime, formatTimestamp } from '../../shared/format';
import { speakerLabel } from '../../shared/minutes';
import { api, errorText } from '../lib/api';
import { useApp } from '../lib/app-context';
import { RecordingEngine, type RecordingResult } from '../lib/recording';
import { BrandLockup, LogoMark } from '../components/Logo';
import { StatusPill } from '../components/Badges';
import { truncate } from '../lib/ui';

type StudioStatus = 'idle' | 'starting' | 'recording' | 'paused' | 'saving' | 'save-error';

interface AudioWaveProps {
  getLevel: () => number;
  active: boolean;
  height: number;
  bars?: number;
  color?: string;
  quietColor?: string;
}

function AudioWaveCanvas({ getLevel, active, height, bars = 64, color = '#C7C5FF', quietColor = 'rgba(255,255,255,0.15)' }: AudioWaveProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const levelRef = useRef(getLevel);
  levelRef.current = getLevel;

  useEffect(() => {
    let raf = 0;
    let smooth = 0;
    const history = new Array<number>(bars).fill(0);
    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const width = canvas.clientWidth;
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.max(1, Math.round(width * dpr));
      const targetH = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const next = active ? Math.min(1, Math.max(0, levelRef.current())) : 0;
      smooth = smooth * 0.74 + next * 0.26;
      history.push(smooth);
      history.shift();
      const gap = bars > 40 ? 4 : 3;
      const barW = Math.max(1.6, (width - (bars - 1) * gap) / bars);
      const mid = height / 2;
      history.forEach((value, index) => {
        const energy = Math.min(1, value * 1.45);
        const barH = Math.max(3, Math.pow(energy, 0.72) * height * 0.92);
        const x = index * (barW + gap);
        const y = mid - barH / 2;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, Math.min(barW / 2, 2.6));
        ctx.fillStyle = value > 0.025 ? color : quietColor;
        ctx.globalAlpha = value > 0.025 ? 0.58 + Math.min(0.42, value) : 1;
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [active, bars, color, height, quietColor]);

  return <canvas ref={canvasRef} className="wave-canvas" style={{ height }} aria-hidden="true" />;
}

function mergeSegment(list: TranscriptSegment[], segment: TranscriptSegment): TranscriptSegment[] {
  const exists = list.some((item) => item.id === segment.id);
  const next = exists ? list.map((item) => (item.id === segment.id ? segment : item)) : [...list, segment];
  return next.sort((a, b) => a.startMs - b.startMs || (a.source === 'remote' ? 0 : 1) - (b.source === 'remote' ? 0 : 1));
}

export function RecordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { meetings, settings, upsertMeeting, removeMeetingLocal, refreshSettings, notify } = useApp();

  const [selectedId, setSelectedId] = useState(() => searchParams.get('meetingId') ?? '');
  const [subject, setSubject] = useState('');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<StudioStatus>('idle');
  const [activeMeeting, setActiveMeeting] = useState<Meeting | null>(null);
  const [liveSegments, setLiveSegments] = useState<TranscriptSegment[]>([]);
  const [pendingChunks, setPendingChunks] = useState(0);
  const [chunkErrors, setChunkErrors] = useState(0);
  const [lastChunkError, setLastChunkError] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [sources, setSources] = useState({ remote: true, local: true });
  const [saveError, setSaveError] = useState('');
  const [mini, setMini] = useState(false);
  const autoStartRequested = searchParams.get('start') === '1';
  const [autoPhase, setAutoPhase] = useState<'none' | 'pending' | 'failed'>(autoStartRequested ? 'pending' : 'none');
  const [consentGate, setConsentGate] = useState(false);
  const [gateChecked, setGateChecked] = useState(false);
  const autoStartedRef = useRef(false);

  const engineRef = useRef<RecordingEngine | null>(null);
  const stoppedResultRef = useRef<RecordingResult | null>(null);
  const liveFeedRef = useRef<HTMLDivElement | null>(null);

  const asrReady = settings !== null && (settings.asr.preset === 'local' || Boolean(settings.asr.baseUrl && settings.asr.hasApiKey));
  const liveEnabled = asrReady && settings?.asr.preset !== 'local';
  const segmentSeconds = settings?.general.segmentSeconds ?? 15;

  const selectableMeetings = useMemo(() => {
    const rank = (meeting: Meeting) => (meeting.status === 'scheduled' ? 0 : meeting.status === 'failed' ? 1 : 2);
    return meetings
      .filter((meeting) => meeting.status !== 'recording' && meeting.status !== 'processing')
      .sort((a, b) => {
        const diff = rank(a) - rank(b);
        if (diff !== 0) return diff;
        const ta = new Date(a.startTime).getTime();
        const tb = new Date(b.startTime).getTime();
        return rank(a) === 0 ? ta - tb : tb - ta;
      });
  }, [meetings]);

  const selectedMeeting = selectedId ? selectableMeetings.find((meeting) => meeting.id === selectedId) ?? null : null;

  useEffect(() => {
    if (selectedId && !meetings.some((meeting) => meeting.id === selectedId)) setSelectedId('');
  }, [selectedId, meetings]);

  useEffect(() => {
    if (status !== 'recording' && status !== 'paused') return;
    const timer = window.setInterval(() => {
      const ms = engineRef.current?.elapsedMs() ?? 0;
      const seconds = Math.floor(ms / 1000);
      setElapsedSec((previous) => (previous === seconds ? previous : seconds));
    }, 180);
    return () => window.clearInterval(timer);
  }, [status]);

  const busy = status === 'recording' || status === 'paused' || status === 'saving';
  useEffect(() => {
    if (!busy) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [busy]);

  useEffect(() => {
    return () => {
      const engine = engineRef.current;
      if (engine) {
        engineRef.current = null;
        void engine.abort();
      }
      void api.app.exitMini().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (liveFeedRef.current) liveFeedRef.current.scrollTop = liveFeedRef.current.scrollHeight;
  }, [liveSegments.length, liveSegments]);

  const openJoin = async (url: string | undefined) => {
    if (!url) return;
    try {
      await api.app.openExternal(url);
      notify('已在浏览器 / Teams 中打开会议链接', 'info');
    } catch (err) {
      notify(errorText(err), 'error');
    }
  };

  const persistResult = async (meetingId: string, result: RecordingResult) => {
    const saved = await api.recording.save({
      meetingId,
      data: result.data,
      mimeType: result.mimeType,
      durationSec: Math.max(1, Math.round(result.durationMs / 1000))
    });
    upsertMeeting(saved);
    notify('录音已保存，正在生成会议纪要', 'success');
    navigate(`/meetings/${saved.id}`, { replace: true });
  };

  const handleStart = async () => {
    if (status === 'starting') return;
    setError('');
    setSaveError('');
    if (selectedId && !selectedMeeting) {
      setError('所选会议已不存在，请重新选择会议或改为快速会议');
      return;
    }
    setStatus('starting');
    let createdQuick: Meeting | null = null;
    let engine: RecordingEngine | null = null;
    try {
      let target: Meeting;
      if (selectedMeeting) {
        target = selectedMeeting;
      } else {
        const now = new Date();
        const fallback = `快速会议 · ${now.getMonth() + 1}月${now.getDate()}日 ${formatTime(now.toISOString())}`;
        target = await api.meetings.create({
          subject: subject.trim() || fallback,
          startTime: now.toISOString(),
          source: 'quick'
        });
        createdQuick = target;
        upsertMeeting(target);
      }

      engine = new RecordingEngine({
        meetingId: target.id,
        segmentMs: segmentSeconds,
        enableLiveTranscription: liveEnabled,
        onChunkStart: () => setPendingChunks((count) => count + 1),
        onChunkResult: (result, _track, _index) => {
          setPendingChunks((count) => Math.max(0, count - 1));
          if (result.ok) {
            if (result.segment) setLiveSegments((previous) => mergeSegment(previous, result.segment as TranscriptSegment));
          } else {
            setChunkErrors((count) => count + 1);
            setLastChunkError(result.error || '实时转写片段识别失败');
          }
        }
      });
      await engine.start();

      const began = await api.recording.begin(target.id);
      engineRef.current = engine;
      setActiveMeeting(began);
      upsertMeeting(began);
      setLiveSegments([]);
      setPendingChunks(0);
      setChunkErrors(0);
      setLastChunkError('');
      setWarnings([...engine.warnings]);
      setSources({ remote: engine.hasRemoteSource(), local: engine.hasLocalSource() });
      setElapsedSec(0);
      setConsent(false);
      setStatus('recording');
      setAutoPhase('none');
      if (settings && settings.general.recordingConsent !== true) {
        void api.settings
          .update({ general: { recordingConsent: true } })
          .then(() => refreshSettings())
          .catch(() => undefined);
      }
      try {
        await api.app.enterMini();
        setMini(true);
      } catch {
        setMini(false);
      }
    } catch (err) {
      if (engine) await engine.abort();
      if (createdQuick) {
        try {
          await api.meetings.remove(createdQuick.id);
        } catch {
          /* ignore cleanup failure */
        }
        removeMeetingLocal(createdQuick.id);
      }
      setError(errorText(err));
      setStatus('idle');
      if (autoStartRequested) setAutoPhase('failed');
    }
  };

  // One-click recording: start immediately instead of showing the preparation page.
  useEffect(() => {
    if (!autoStartRequested || autoStartedRef.current) return;
    autoStartedRef.current = true;
    if (settings?.general.recordingConsent) {
      void handleStart();
    } else {
      setConsentGate(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStartRequested, settings]);

  const confirmGateAndStart = async () => {
    if (!gateChecked) return;
    setConsentGate(false);
    try {
      await api.settings.update({ general: { recordingConsent: true } });
      await refreshSettings();
    } catch {
      /* the checkbox itself is the acknowledgement; keep starting */
    }
    await handleStart();
  };

  const togglePause = () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (status === 'recording') {
      engine.pause();
      setStatus('paused');
    } else if (status === 'paused') {
      engine.resume();
      setStatus('recording');
    }
  };

  const handleStop = async () => {
    const engine = engineRef.current;
    if (!engine || !activeMeeting || status === 'saving' || status === 'save-error') return;
    if (mini) {
      try {
        await api.app.exitMini();
      } catch {
        /* ignore */
      }
      setMini(false);
    }
    setStatus('saving');
    setError('');
    try {
      const result = await engine.stop();
      engineRef.current = null;
      stoppedResultRef.current = result;
      setWarnings(result.warnings);
      await persistResult(activeMeeting.id, result);
    } catch (err) {
      setSaveError(errorText(err));
      setStatus('save-error');
    }
  };

  const retrySave = async () => {
    const result = stoppedResultRef.current;
    if (!activeMeeting || !result) return;
    setStatus('saving');
    setSaveError('');
    try {
      await persistResult(activeMeeting.id, result);
    } catch (err) {
      setSaveError(errorText(err));
      setStatus('save-error');
    }
  };

  const expandFromMini = async () => {
    try {
      await api.app.exitMini();
    } catch {
      /* ignore */
    }
    setMini(false);
  };

  const collapseToMini = async () => {
    try {
      await api.app.enterMini();
      setMini(true);
    } catch {
      /* ignore */
    }
  };

  const recordingLevel = () => {
    const levels = engineRef.current?.getLevels();
    if (!levels) return 0;
    return Math.min(1, Math.max(levels.remote, levels.local, (levels.remote + levels.local) * 0.55));
  };

  const topbarNote =
    status === 'starting'
      ? '正在准备音频源…'
      : status === 'recording' || status === 'paused'
        ? '录制中 · 请先结束录制'
        : status === 'saving'
          ? '正在保存录音，请稍候…'
          : '';

  const isActiveView = Boolean(activeMeeting) && status !== 'idle' && status !== 'starting';

  if (consentGate) {
    return (
      <div className="consent-gate">
        <div className="consent-gate-card">
          <h2>确认录音许可</h2>
          <p>请确认已告知参会者并获得录音许可。</p>
          <label className="consent-check">
            <input type="checkbox" checked={gateChecked} onChange={(event) => setGateChecked(event.target.checked)} />
            <span className="check-ui">
              <Check size={13} />
            </span>
            <span>已告知参会者并获录音许可。</span>
          </label>
          <div className="state-actions">
            <button type="button" className="btn btn-ghost" onClick={() => navigate('/')}>
              取消
            </button>
            <button type="button" className="btn btn-primary" disabled={!gateChecked} onClick={() => void confirmGateAndStart()}>
              开始录制
            </button>
          </div>
          <p className="consent-gate-note">确认后不再提示，可在设置中重置。</p>
        </div>
      </div>
    );
  }

  if (!isActiveView && autoPhase === 'pending') {
    return (
      <div className="consent-gate">
        <div className="consent-gate-loading">
          <Loader2 size={18} className="spin" /> 正在准备录制…
        </div>
      </div>
    );
  }

  if (mini && activeMeeting && (status === 'recording' || status === 'paused' || status === 'saving')) {
    return (
      <div className="mini-page">
        <div className="mini-drag">
          <span className="mini-brand">
            <LogoMark size={15} /> TeMates
          </span>
          <span className="mini-label">{status === 'paused' ? '已暂停' : status === 'saving' ? '保存中' : '录制中'}</span>
        </div>
        <div className="mini-body">
          <div className="mini-main">
            <span className={`mini-dot ${status === 'paused' || status === 'saving' ? 'is-paused' : ''}`} />
            <span className="mini-timer">{formatClock(elapsedSec)}</span>
          </div>
          <span className="mini-subject" title={activeMeeting.subject}>
            {activeMeeting.subject}
          </span>
          <div className="mini-controls">
            <button type="button" className="mini-btn" onClick={togglePause} disabled={status === 'saving'} title={status === 'paused' ? '继续' : '暂停'}>
              {status === 'paused' ? <Play size={15} /> : <Pause size={15} />}
            </button>
            <button type="button" className="mini-btn mini-btn-stop" onClick={handleStop} disabled={status === 'saving'} title="结束录制">
              {status === 'saving' ? <Loader2 size={15} className="spin" /> : <Square size={12} fill="currentColor" />}
            </button>
            <button type="button" className="mini-btn" onClick={() => void expandFromMini()} disabled={status === 'saving'} title="展开窗口">
              <Maximize2 size={14} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="studio-page">
      <header className="studio-topbar">
        {busy || status === 'starting' || status === 'save-error' ? (
          <span className="studio-brand">
            <BrandLockup compact />
          </span>
        ) : (
          <Link to="/" className="studio-brand" aria-label="TeMates 首页">
            <BrandLockup compact />
          </Link>
        )}
        <div className="studio-topbar-title">录音室</div>
        <div className="studio-topbar-right">
          {topbarNote ? (
            <span className="studio-topbar-note">
              {(status === 'recording' || status === 'paused') && <span className="rec-dot" />}
              {topbarNote}
            </span>
          ) : status === 'save-error' ? (
            <span className="studio-topbar-note">录音尚未保存</span>
          ) : (
            <Link to="/" className="studio-exit">
              退出录音室
            </Link>
          )}
        </div>
      </header>

      <div className="studio-content">
        {!isActiveView && (
          <div className="studio-setup">
            <div className="studio-setup-left">
              <h1>准备录制</h1>
              <p className="studio-lead">记录 Teams 远端声音与本机麦克风，自动转写并生成纪要。</p>

              {error && (
                <div className="studio-error" role="alert">
                  <CircleAlert size={18} />
                  <span>{error}</span>
                </div>
              )}

              <div className="studio-form-card">
                <label className="studio-field">
                  <span className="studio-field-label">关联会议</span>
                  <div className="select-wrap">
                    <select
                      value={selectedId}
                      onChange={(event) => setSelectedId(event.target.value)}
                      disabled={status === 'starting'}
                      aria-label="关联会议"
                    >
                      <option value="">快速会议</option>
                      {selectableMeetings.map((meeting) => (
                        <option key={meeting.id} value={meeting.id}>
                          {meeting.status === 'scheduled'
                            ? `${formatFullDate(meeting.startTime)} · ${meeting.subject}`
                            : `[${meeting.status === 'ready' ? '已有纪要' : meeting.status === 'failed' ? '处理异常' : '已有记录'}] ${meeting.subject}`}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={17} className="select-chevron" />
                  </div>
                </label>

                {selectedMeeting ? (
                  <div className="selected-meeting">
                    <div className="selected-meeting-top">
                      <StatusPill meeting={selectedMeeting} />
                      <span className="selected-meeting-time">{formatFullDate(selectedMeeting.startTime)}</span>
                    </div>
                    <strong>{selectedMeeting.subject}</strong>
                    <div className="selected-meeting-bottom">
                      <span>
                        {selectedMeeting.attendees.length > 0 ? `${selectedMeeting.attendees.length} 位参会人` : '未记录参会人'}
                        {selectedMeeting.joinUrl ? ' · 已关联 Teams 链接' : ' · 未关联会议链接'}
                      </span>
                      {selectedMeeting.joinUrl && (
                        <button type="button" className="studio-join-btn" onClick={() => openJoin(selectedMeeting.joinUrl)} disabled={status === 'starting'}>
                          <ExternalLink size={14} /> 打开 Teams 会议
                        </button>
                      )}
                    </div>
                    {(selectedMeeting.minutes || selectedMeeting.transcript.length > 0) && (
                      <div className="studio-inline-warn">
                        <TriangleAlert size={14} />
                        该会议已有内容，重新录制将清空。
                      </div>
                    )}
                  </div>
                ) : (
                  <label className="studio-field">
                    <span className="studio-field-label">
                      会议主题 <em>可留空</em>
                    </span>
                    <input
                      className="studio-input"
                      value={subject}
                      onChange={(event) => setSubject(event.target.value)}
                      placeholder="输入会议主题"
                      maxLength={120}
                      disabled={status === 'starting'}
                    />
                  </label>
                )}
              </div>

              <div className="source-grid">
                <div className="source-tile">
                  <span className="source-icon source-icon-indigo">
                    <Radio size={19} />
                  </span>
                  <div>
                    <strong>系统声音</strong>
                    <span>Teams 远端声音</span>
                  </div>
                </div>
                <div className="source-tile">
                  <span className="source-icon source-icon-coral">
                    <Mic size={19} />
                  </span>
                  <div>
                    <strong>本机麦克风</strong>
                    <span>本机发言</span>
                  </div>
                </div>
              </div>

              <div className={`studio-ai-line ${liveEnabled ? 'is-on' : 'is-off'}`}>
                {liveEnabled ? <Sparkles size={15} /> : <Info size={15} />}
                <span>
                  {liveEnabled ? `实时转写已开启 · 每 ${segmentSeconds} 秒更新` : '未配置转写，仅保存录音'}
                </span>
                {!liveEnabled && (
                  <button type="button" className="studio-inline-link" onClick={() => navigate('/settings')}>
                    去配置
                  </button>
                )}
              </div>

              <label className="consent-check">
                <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} disabled={status === 'starting'} />
                <span className="check-ui">
                  <Check size={13} />
                </span>
                <span>已告知参会者并获录音许可，录音仅存本机。</span>
              </label>

              <div className="studio-start-row">
                <button
                  type="button"
                  className="btn btn-accent btn-xl"
                  onClick={handleStart}
                  disabled={!consent || status === 'starting' || Boolean(selectedId && !selectedMeeting)}
                >
                  {status === 'starting' ? (
                    <>
                      <Loader2 size={19} className="spin" /> 正在准备音频源…
                    </>
                  ) : (
                    <>
                      <Video size={19} /> 开始录制
                    </>
                  )}
                </button>
                <span className="studio-start-hint">
                  <ShieldCheck size={14} /> 仅保存在本机
                </span>
              </div>
            </div>

            <aside className="studio-aside">
              <div className="studio-tip-card">
                <h3>录制提示</h3>
                <ol>
                  <li>
                    <span>01</span>
                    <div>
                      <strong>先加入会议</strong>
                      <p>确认扬声器有声音。</p>
                    </div>
                  </li>
                  <li>
                    <span>02</span>
                    <div>
                      <strong>建议戴耳机</strong>
                      <p>减少回声与重复拾音。</p>
                    </div>
                  </li>
                  <li>
                    <span>03</span>
                    <div>
                      <strong>关闭无关声音</strong>
                      <p>通知与音乐也会被录下。</p>
                    </div>
                  </li>
                </ol>
              </div>
              <div className="studio-aside-note">
                <AudioLines size={16} />
                <span>录制中请勿关闭 TeMates。</span>
              </div>
            </aside>
          </div>
        )}

        {isActiveView && activeMeeting && status !== 'save-error' && (
          <div className="studio-recording">
            <div className="studio-rec-main">
              <div className="rec-topline">
                <span className={`rec-badge ${status === 'paused' ? 'is-paused' : status === 'saving' ? 'is-saving' : ''}`}>
                  <span className="rec-dot" />
                  {status === 'saving' ? '正在保存录音' : status === 'paused' ? '已暂停' : 'REC · 正在录制'}
                </span>
                <span className="rec-subject">{activeMeeting.subject}</span>
                <button type="button" className="rec-mini-btn" onClick={() => void collapseToMini()} title="收起到迷你窗口">
                  <Minimize2 size={13} /> 迷你窗口
                </button>
              </div>

              <div className="rec-timer" aria-live="off">
                {formatClock(elapsedSec)}
              </div>
              <div className="rec-date">
                {formatLongToday(new Date())} · {activeMeeting.source === 'quick' ? '快速会议' : '关联会议'} · WebM / Opus
              </div>

              <div className="rec-wave">
                <AudioWaveCanvas
                  getLevel={recordingLevel}
                  active={status === 'recording'}
                  height={116}
                  bars={72}
                  color="#C7C5FF"
                  quietColor="rgba(255,255,255,0.14)"
                />
              </div>

              <div className="rec-sources">
                <div className={`rec-source ${sources.remote ? '' : 'is-off'}`}>
                  <div className="rec-source-head">
                    <span className="rec-source-icon remote">
                      <Radio size={16} />
                    </span>
                    <div>
                      <strong>系统声音</strong>
                      <span>Teams 远端参会人</span>
                    </div>
                    <em>{sources.remote ? (status === 'paused' ? '已暂停' : status === 'saving' ? '已停止' : '采集中') : '未捕获'}</em>
                  </div>
                  <AudioWaveCanvas
                    getLevel={() => engineRef.current?.getLevels().remote ?? 0}
                    active={status === 'recording' && sources.remote}
                    height={42}
                    bars={32}
                    color="#9DB4FF"
                    quietColor="rgba(157,180,255,0.16)"
                  />
                </div>
                <div className={`rec-source ${sources.local ? '' : 'is-off'}`}>
                  <div className="rec-source-head">
                    <span className="rec-source-icon local">
                      <Mic size={16} />
                    </span>
                    <div>
                      <strong>本机麦克风</strong>
                      <span>{settings?.general.displayName || '我（本机）'}</span>
                    </div>
                    <em>{sources.local ? (status === 'paused' ? '已暂停' : status === 'saving' ? '已停止' : '采集中') : '未捕获'}</em>
                  </div>
                  <AudioWaveCanvas
                    getLevel={() => engineRef.current?.getLevels().local ?? 0}
                    active={status === 'recording' && sources.local}
                    height={42}
                    bars={32}
                    color="#F2A7D8"
                    quietColor="rgba(242,167,216,0.16)"
                  />
                </div>
              </div>

              {warnings.length > 0 && (
                <div className="studio-warn" role="status">
                  <TriangleAlert size={18} />
                  <div>
                    {warnings.map((warning, index) => (
                      <p key={index}>{warning}</p>
                    ))}
                  </div>
                </div>
              )}

              {error && (
                <div className="studio-error" role="alert">
                  <CircleAlert size={18} />
                  <span>{error}</span>
                </div>
              )}

              <div className="rec-controls">
                <button type="button" className="btn btn-on-dark btn-lg" onClick={togglePause} disabled={status === 'saving'}>
                  {status === 'paused' ? <Play size={18} /> : <Pause size={18} />}
                  {status === 'paused' ? '继续录制' : '暂停'}
                </button>
                <button type="button" className="btn btn-danger-solid btn-lg" onClick={handleStop} disabled={status === 'saving'}>
                  {status === 'saving' ? <Loader2 size={18} className="spin" /> : <Square size={16} fill="currentColor" />}
                  {status === 'saving' ? '正在保存录音…' : '结束并生成纪要'}
                </button>
              </div>
              <p className="rec-hint">
                {status === 'saving'
                  ? '正在保存，请稍候…'
                  : '结束后自动保存、转写并生成纪要。'}
              </p>
            </div>

            <aside className="studio-live">
              <div className="studio-live-head">
                <div>
                  <div className="eyebrow eyebrow-light">LIVE TRANSCRIPT</div>
                  <h3>实时转写</h3>
                </div>
                <span className={`live-state ${liveEnabled ? 'is-on' : 'is-off'}`}>
                  {!liveEnabled ? (
                    '未开启'
                  ) : pendingChunks > 0 ? (
                    <>
                      <Loader2 size={13} className="spin" /> 识别中
                    </>
                  ) : (
                    '实时更新'
                  )}
                </span>
              </div>

              {liveEnabled && chunkErrors > 0 && (
                <div className="live-error">
                  <CircleAlert size={15} />
                  <span>
                    有 {chunkErrors} 个实时片段识别失败，结束后会自动重试完整转写。
                    {lastChunkError ? `（${truncate(lastChunkError, 70)}）` : ''}
                  </span>
                </div>
              )}

              <div className="live-feed" ref={liveFeedRef}>
                {liveSegments.length === 0 ? (
                  <div className="live-empty">
                    <AudioLines size={28} strokeWidth={1.5} />
                    <strong>{liveEnabled ? '等待第一段发言…' : '实时转写未开启'}</strong>
                    <p>
                      {liveEnabled
                        ? `每 ${segmentSeconds} 秒更新一次，请稍候。`
                        : '未配置转写，本次仅保存录音。'}
                    </p>
                  </div>
                ) : (
                  liveSegments.map((segment) => (
                    <div key={segment.id} className="live-line">
                      <div className="live-line-meta">
                        <span className="live-line-time">{formatTimestamp(segment.startMs)}</span>
                        <span className={`speaker-chip ${segment.source === 'remote' ? 'speaker-remote' : 'speaker-local'}`}>
                          {segment.source === 'remote' ? <Radio size={11} /> : <Mic size={11} />}
                          {speakerLabel(segment)}
                        </span>
                      </div>
                      <p>{segment.text}</p>
                    </div>
                  ))
                )}
              </div>
              
            </aside>
          </div>
        )}

        {status === 'save-error' && activeMeeting && (
          <div className="studio-save-error">
            <div className="studio-save-error-card">
              <div className="studio-error-icon">
                <TriangleAlert size={28} />
              </div>
              <div className="eyebrow eyebrow-light">SAVE FAILED</div>
              <h2>录音未能写入磁盘</h2>
              <p>录音暂存在内存中，请检查磁盘空间或目录权限后重试。</p>
              <div className="studio-save-error-detail">
                <CircleAlert size={15} />
                <span>{saveError || '保存失败'}</span>
              </div>
              <div className="state-actions">
                {stoppedResultRef.current && (
                  <button type="button" className="btn btn-accent btn-lg" onClick={retrySave}>
                    <Sparkles size={17} /> 重试保存
                  </button>
                )}
              </div>
              <p className="studio-legal">数据目录：{settings?.general.dataDir}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
