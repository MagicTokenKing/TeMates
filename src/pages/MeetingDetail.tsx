import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Headphones,
  Info,
  Loader2,
  MessageSquareText,
  Mic,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  TriangleAlert,
  UserRound,
  Video,
  WandSparkles
} from 'lucide-react';
import type { ActionItem, Meeting, Minutes, TranscriptSegment } from '../../shared/types';
import { formatDuration, formatFullDate, formatTimestamp } from '../../shared/format';
import { speakerLabel } from '../../shared/minutes';
import { api, errorText } from '../lib/api';
import { useApp } from '../lib/app-context';
import { PRIORITY_LABELS, SOURCE_LABELS, truncate } from '../lib/ui';
import { AvatarStack, ModeChip, StatusPill } from '../components/Badges';
import { AudioPlayer } from '../components/AudioPlayer';
import { Modal } from '../components/Modal';

type TabKey = 'minutes' | 'transcript' | 'audio';
type ConfirmKind = 'delete' | 'retranscribe' | 'rerecord';

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const keyword = query.trim();
  if (!keyword) return <>{text}</>;
  const parts = text.split(new RegExp(`(${escapeRegExp(keyword)})`, 'ig'));
  return (
    <>
      {parts.map((part, index) =>
        part.toLowerCase() === keyword.toLowerCase() ? <mark key={index}>{part}</mark> : <span key={index}>{part}</span>
      )}
    </>
  );
}

function SectionHeading({ index, title, count }: { index: string; title: string; count?: number }) {
  return (
    <div className="section-heading">
      <span className="section-index">{index}</span>
      <h2>{title}</h2>
      {typeof count === 'number' && <span className="section-count">{count}</span>}
      <span className="section-rule" />
    </div>
  );
}

function TranscriptList({ segments, query, forceHours }: { segments: TranscriptSegment[]; query: string; forceHours: boolean }) {
  const keyword = query.trim().toLowerCase();
  const visible = keyword
    ? segments.filter((segment) => `${speakerLabel(segment)} ${segment.text}`.toLowerCase().includes(keyword))
    : segments;
  if (visible.length === 0) {
    return (
      <div className="transcript-empty">
        <Search size={22} strokeWidth={1.6} />
        <strong>没有匹配的转写片段</strong>
        <p>换个关键词试试，或清空搜索查看全部内容。</p>
      </div>
    );
  }
  return (
    <div className="transcript-list">
      {visible.map((segment) => {
        const label = speakerLabel(segment);
        const speakerClass = segment.source === 'remote' ? 'speaker-remote' : segment.source === 'local' ? 'speaker-local' : 'speaker-mixed';
        const Icon = segment.source === 'remote' ? Radio : segment.source === 'local' ? Mic : MessageSquareText;
        return (
          <article key={segment.id} className="transcript-row">
            <div className="transcript-time">{formatTimestamp(segment.startMs, forceHours)}</div>
            <div className="transcript-content">
              <span className={`speaker-chip ${speakerClass}`}>
                <Icon size={12} />
                <HighlightText text={label} query={query} />
              </span>
              <p>
                <HighlightText text={segment.text} query={query} />
              </p>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function MinutesView({
  meeting,
  minutes,
  llmReady,
  busy,
  onOpenSettings
}: {
  meeting: Meeting;
  minutes: Minutes;
  llmReady: boolean;
  busy: boolean;
  onRegenerate?: () => void;
  onOpenSettings: () => void;
}) {
  const totalWords = useMemo(() => meeting.transcript.reduce((sum, segment) => sum + segment.text.replace(/\s+/g, '').length, 0), [meeting.transcript]);
  const generatedLabel = formatFullDate(minutes.generatedAt);
  return (
    <div className="minutes-wrap">
      {minutes.mode === 'extractive' && (
        <div className="notice notice-amber">
          <Info size={17} />
          <div className="notice-body">
            <strong>当前为“基础提取”纪要</strong>
            <span>由规则从转写原句中筛选，未经大模型润色，可能遗漏或误判，建议人工复核。</span>
            {!llmReady && (
              <button type="button" className="link-btn" onClick={onOpenSettings}>
                配置 AI 模型
              </button>
            )}
          </div>
        </div>
      )}

      <div className="minutes-grid">
        <div className="minutes-main">
          <section className="card minutes-overview">
            <SectionHeading index="01" title="会议概览" />
            <p className="overview-text">{minutes.overview || '暂无会议概览。'}</p>
          </section>

          <section className="card minutes-section">
            <SectionHeading index="02" title="核心要点" count={minutes.keyPoints.length} />
            {minutes.keyPoints.length > 0 ? (
              <ol className="keypoints-list">
                {minutes.keyPoints.map((point, index) => (
                  <li key={index}>
                    <span className="kp-num">{String(index + 1).padStart(2, '0')}</span>
                    <p>{point}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="section-empty">本次会议未提取到明确的核心要点。</p>
            )}
          </section>

          <div className="minutes-two-col">
            <section className="card minutes-section">
              <SectionHeading index="03" title="决议事项" count={minutes.decisions.length} />
              {minutes.decisions.length > 0 ? (
                <ul className="decision-list">
                  {minutes.decisions.map((decision, index) => (
                    <li key={index} className="decision-item">
                      <span className="decision-mark">
                        <Check size={13} />
                      </span>
                      <div>
                        <p>{decision.content}</p>
                        {decision.owner && <span className="decision-owner">负责人：{decision.owner}</span>}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="section-empty">本次会议未识别到明确的决议事项。</p>
              )}
            </section>

            <section className="card minutes-section">
              <SectionHeading index="04" title="风险与关注" count={minutes.risks.length} />
              {minutes.risks.length > 0 ? (
                <ul className="risk-list">
                  {minutes.risks.map((risk, index) => (
                    <li key={index}>
                      <span className="risk-dot" />
                      <p>{risk}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="section-empty">本次会议未识别到明确的风险或阻塞项。</p>
              )}
            </section>
          </div>
        </div>

        <aside className="minutes-side">
          <section className="card action-card">
            <SectionHeading index="05" title="待办事项" count={minutes.actionItems.length} />
            {minutes.actionItems.length > 0 ? (
              <ul className="action-list">
                {minutes.actionItems.map((item: ActionItem, index) => (
                  <li key={index} className="action-item">
                    <span className={`action-check priority-${item.priority}`} aria-hidden="true" />
                    <div className="action-body">
                      <div className="action-task">{item.task}</div>
                      <div className="action-meta">
                        <span className="action-owner">
                          <UserRound size={12} />
                          {item.owner || '待定'}
                        </span>
                        <span className={`due-chip ${!item.dueDate || item.dueDate === '待定' ? 'is-tbd' : ''}`}>
                          <CalendarClock size={12} />
                          {item.dueDate || '待定'}
                        </span>
                        <span className={`priority-chip priority-${item.priority}`}>{PRIORITY_LABELS[item.priority]}</span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="section-empty">本次会议未识别到明确的待办事项。</p>
            )}
          </section>

          <section className="card highlights-card">
            <SectionHeading index="06" title="会议亮点" count={minutes.highlights.length} />
            {minutes.highlights.length > 0 ? (
              <div className="highlight-list">
                {minutes.highlights.map((quote, index) => (
                  <blockquote key={index} className="highlight-quote">
                    <span className="quote-mark">“</span>
                    {quote}
                  </blockquote>
                ))}
              </div>
            ) : (
              <p className="section-empty">本次会议未摘录到亮点原句。</p>
            )}
          </section>

          <div className="minutes-meta">
            <span>生成于 {generatedLabel}</span>
            <span>
              全文约 {totalWords} 字 · {minutes.model ? `模型 ${minutes.model}` : minutes.mode === 'llm' ? 'AI 生成' : '基础提取'}
            </span>
            <span>请结合全文转写核对关键信息与待办归属。</span>
          </div>
        </aside>
      </div>

      {busy && (
        <div className="inline-busy">
          <Loader2 size={15} className="spin" /> 正在重新生成纪要…
        </div>
      )}
    </div>
  );
}

function ProcessingView({ meeting }: { meeting: Meeting }) {
  const steps = [
    { key: 'saving', title: '保存录音文件', desc: '把系统声音与本机麦克风写入本地 WebM / Opus 音频' },
    { key: 'transcribing', title: '语音转写', desc: '按时间顺序识别发言，生成带时间戳的文字稿' },
    { key: 'summarizing', title: '生成会议纪要', desc: '提炼概览、要点、决议、待办、风险与亮点' }
  ] as const;
  const rank: Record<string, number> = { saving: 0, transcribing: 1, summarizing: 2, done: 3 };
  const current = rank[meeting.processing?.step ?? 'saving'] ?? 0;
  const segments = [...meeting.transcript].sort((a, b) => a.startMs - b.startMs).slice(-6);
  const forceHours = meeting.transcript.some((segment) => segment.endMs >= 3_600_000);

  return (
    <div className="processing-grid">
      <section className="card processing-card">
        <div className="processing-visual" aria-hidden="true">
          <span className="pulse-ring pulse-ring-1" />
          <span className="pulse-ring pulse-ring-2" />
          <span className="pulse-core">
            <Sparkles size={26} />
          </span>
        </div>
        <div className="eyebrow">PROCESSING</div>
        <h2>正在整理这场会议</h2>
        <p className="processing-message">{meeting.processing?.message || '请稍候，TeMates 正在处理录音…'}</p>
        <ol className="step-list">
          {steps.map((step, index) => {
            const state = index < current ? 'done' : index === current ? 'active' : 'pending';
            return (
              <li key={step.key} className={`step-item step-${state}`}>
                <span className="step-marker">
                  {state === 'done' ? <Check size={15} /> : state === 'active' ? <Loader2 size={15} className="spin" /> : index + 1}
                </span>
                <div>
                  <strong>{step.title}</strong>
                  <span>{step.desc}</span>
                </div>
                <em>{state === 'done' ? '已完成' : state === 'active' ? '进行中' : '等待中'}</em>
              </li>
            );
          })}
        </ol>
        <p className="processing-hint">处理在后台进行，可以离开此页面；完成后“会议记录”中会显示结果。请勿在录制过程中退出应用。</p>
      </section>

      <section className="card live-peek">
        <div className="card-heading">
          <div>
            <div className="eyebrow">LIVE TRANSCRIPT</div>
            <h3>实时转写片段</h3>
          </div>
          <span className="todo-count">{meeting.transcript.length} 段</span>
        </div>
        {segments.length > 0 ? (
          <>
            <div className="live-peek-list">
              {segments.map((segment) => (
                <div key={segment.id} className="live-peek-item">
                  <div className="live-peek-meta">
                    <span className="live-peek-time">{formatTimestamp(segment.startMs, forceHours)}</span>
                    <span className={`speaker-chip ${segment.source === 'remote' ? 'speaker-remote' : 'speaker-local'}`}>
                      {speakerLabel(segment)}
                    </span>
                  </div>
                  <p>{truncate(segment.text, 140)}</p>
                </div>
              ))}
            </div>
            <p className="live-peek-foot">全部片段将在处理完成后汇总为完整文字稿。</p>
          </>
        ) : (
          <div className="live-peek-empty">
            <MessageSquareText size={24} strokeWidth={1.5} />
            <strong>还没有转写片段</strong>
            <p>如果实时片段识别较慢，完成后会自动对完整录音重新转写，不会遗漏内容。</p>
          </div>
        )}
      </section>
    </div>
  );
}

export function MeetingDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { meetings, settings, notify, upsertMeeting, removeMeetingLocal } = useApp();
  const meeting = meetings.find((item) => item.id === id);
  const [tab, setTab] = useState<TabKey>(() => (meeting && meeting.status === 'recorded' && meeting.transcript.length > 0 && !meeting.minutes ? 'transcript' : 'minutes'));
  const [transcriptQuery, setTranscriptQuery] = useState('');
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    setTab(meeting && !meeting.minutes && meeting.transcript.length > 0 && meeting.status === 'recorded' ? 'transcript' : 'minutes');
    setTranscriptQuery('');
  }, [id]);

  if (!meeting) {
    return (
      <div className="page detail-page">
        <div className="card library-empty">
          <div className="empty-icon">
            <CircleAlert size={26} strokeWidth={1.6} />
          </div>
          <strong>会议记录不存在</strong>
          <p>这条记录可能已被删除，或者链接已经失效。</p>
          <Link to="/meetings" className="btn btn-primary">
            <ArrowLeft size={16} /> 返回会议记录
          </Link>
        </div>
      </div>
    );
  }

  const hasAudio = Boolean(meeting.audioFile);
  const hasTranscript = meeting.transcript.length > 0;
  const canExport = Boolean(meeting.minutes || hasTranscript);
  const asrReady = settings !== null && (settings.asr.preset === 'local' || Boolean(settings.asr.baseUrl && settings.asr.hasApiKey));
  const llmReady = settings !== null && Boolean(settings.llm.baseUrl) && (settings.llm.preset === 'ollama' || settings.llm.hasApiKey);
  const sortedTranscript = [...meeting.transcript].sort((a, b) => a.startMs - b.startMs);
  const forceHours = sortedTranscript.some((segment) => segment.endMs >= 3_600_000 || segment.startMs >= 3_600_000);
  const transcriptWords = sortedTranscript.reduce((sum, segment) => sum + segment.text.replace(/\s+/g, '').length, 0);

  const exportMarkdown = async () => {
    setBusyAction('export');
    try {
      const result = await api.meetings.exportMarkdown(meeting.id);
      if (result.ok) notify('Markdown 纪要已导出', 'success');
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const copyMarkdown = async () => {
    setBusyAction('copy');
    try {
      await api.meetings.copyMarkdown(meeting.id);
      notify('Markdown 纪要已复制到剪贴板', 'success');
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const regenerate = async () => {
    setBusyAction('regen');
    try {
      const updated = await api.meetings.reprocess(meeting.id, { retranscribe: false });
      upsertMeeting(updated);
      setTab('minutes');
      notify('已开始生成会议纪要', 'info');
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const openSettings = () => navigate('/settings');

  const joinTeams = async () => {
    if (!meeting.joinUrl) return;
    try {
      await api.app.openExternal(meeting.joinUrl);
    } catch (error) {
      notify(errorText(error), 'error');
    }
  };

  const runConfirm = async () => {
    if (!confirm) return;
    const action = confirm;
    setConfirm(null);
    if (action === 'delete') {
      setBusyAction('delete');
      try {
        await api.meetings.remove(meeting.id);
        removeMeetingLocal(meeting.id);
        notify('会议记录已删除', 'success');
        navigate('/meetings', { replace: true });
      } catch (error) {
        notify(errorText(error), 'error');
      } finally {
        setBusyAction(null);
      }
      return;
    }
    if (action === 'rerecord') {
      navigate(`/record?meetingId=${meeting.id}`);
      return;
    }
    setBusyAction('retranscribe');
    try {
      const updated = await api.meetings.reprocess(meeting.id, { retranscribe: true });
      upsertMeeting(updated);
      setTab('minutes');
      notify('已开始重新转写完整录音', 'info');
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const confirmCopy: Record<ConfirmKind, { title: string; body: string; action: string; danger?: boolean }> = {
    delete: {
      title: '删除这条会议记录？',
      body: '将同时删除本机保存的录音文件、文字稿与纪要，且无法恢复。',
      action: '确认删除',
      danger: true
    },
    retranscribe: {
      title: '重新转写完整录音？',
      body: '当前的文字稿与纪要会被新的转写结果替换。录音较长时可能需要几分钟，请保持网络与转写服务可用。',
      action: '重新转写'
    },
    rerecord: {
      title: '重新录制这场会议？',
      body: '新录制开始时会清空当前的文字稿与纪要，并覆盖旧录音。如果只是缺少转写，建议优先重试处理。',
      action: '去录音室'
    }
  };

  const isProcessing = meeting.status === 'processing' || meeting.status === 'recording';
  const isFailed = meeting.status === 'failed';
  const isScheduled = meeting.status === 'scheduled';
  const isReady = meeting.status === 'ready' && Boolean(meeting.minutes);
  const isRecorded = meeting.status === 'recorded' || (meeting.status === 'ready' && !meeting.minutes);
  const showTabs = isReady || (isRecorded && hasTranscript);

  return (
    <div className="page detail-page">
      <div className="detail-topbar">
        <Link to="/meetings" className="back-link">
          <ArrowLeft size={16} /> 返回会议记录
        </Link>
        <div className="detail-actions">
          {canExport && (
            <button type="button" className="btn btn-outline btn-sm" onClick={copyMarkdown} disabled={busyAction === 'copy'}>
              {busyAction === 'copy' ? <Loader2 size={15} className="spin" /> : <Copy size={15} />} 复制 Markdown
            </button>
          )}
          {canExport && (
            <button type="button" className="btn btn-primary btn-sm" onClick={exportMarkdown} disabled={busyAction === 'export'}>
              {busyAction === 'export' ? <Loader2 size={15} className="spin" /> : <Download size={15} />} 导出 Markdown
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm btn-danger-ghost" onClick={() => setConfirm('delete')} disabled={busyAction === 'delete'}>
            <Trash2 size={15} /> 删除
          </button>
        </div>
      </div>

      <header className="card detail-hero">
        <div className="detail-hero-main">
          <div className="eyebrow">MEETING RECORD · {formatFullDate(meeting.startTime)}</div>
          <h1>{meeting.subject}</h1>
          <div className="detail-meta">
            <span>
              <CalendarDays size={15} />
              {formatFullDate(meeting.startTime)}
            </span>
            {meeting.durationSec ? (
              <span>
                <Clock3 size={15} />
                {formatDuration(meeting.durationSec)}
              </span>
            ) : null}
            <span>
              <Video size={15} />
              {SOURCE_LABELS[meeting.source]}
            </span>
            {hasAudio && (
              <span>
                <Headphones size={15} />
                含录音
              </span>
            )}
          </div>
          <div className="detail-people">
            {meeting.attendees.length > 0 ? (
              <>
                <AvatarStack names={meeting.attendees} max={7} />
                <span>{meeting.attendees.length} 位参会人</span>
              </>
            ) : (
              <span>未记录参会人</span>
            )}
            {meeting.organizer && (
              <span className="detail-organizer">
                <span className="meta-dot">·</span> 组织者：{meeting.organizer}
              </span>
            )}
          </div>
        </div>
        <div className="detail-hero-side">
          <StatusPill meeting={meeting} />
          {meeting.minutes && <ModeChip minutes={meeting.minutes} />}
          {meeting.isSample && <span className="sample-tag">演示数据</span>}
        </div>
      </header>

      {meeting.isSample && (
        <div className="notice notice-sample">
          <Info size={16} />
          <span>这是一条演示数据（模拟内容），用于展示 TeMates 的界面与纪要结构，不代表真实会议或真实人物。</span>
        </div>
      )}

      {isScheduled && (
        <section className="card state-card schedule-card">
          <div className="state-icon state-icon-sage">
            <CalendarDays size={26} />
          </div>
          <div className="eyebrow">SCHEDULED</div>
          <h2>会议尚未开始</h2>
          <p className="state-desc">已加入日程。入会后回到这里或录音室，TeMates 会同时记录 Teams 远端声音与本机麦克风。</p>
          <div className="schedule-facts">
            <div>
              <span>开始时间</span>
              <strong>{formatFullDate(meeting.startTime)}</strong>
            </div>
            <div>
              <span>结束时间</span>
              <strong>{meeting.endTime ? formatFullDate(meeting.endTime) : '未设置'}</strong>
            </div>
            <div>
              <span>预计时长</span>
              <strong>{formatDuration(meeting.endTime ? (new Date(meeting.endTime).getTime() - new Date(meeting.startTime).getTime()) / 1000 : 0)}</strong>
            </div>
            <div>
              <span>会议来源</span>
              <strong>{SOURCE_LABELS[meeting.source]}</strong>
            </div>
          </div>
          <div className="state-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => navigate(`/record?meetingId=${meeting.id}`)}>
              <Video size={17} /> 进入录音室
            </button>
            {meeting.joinUrl && (
              <button type="button" className="btn btn-outline btn-lg" onClick={joinTeams}>
                <ExternalLink size={16} /> 打开 Teams 会议
              </button>
            )}
          </div>
          <p className="state-hint">建议先打开 Teams 入会，确认扬声器有声音，再在录音室点击“开始录制”。</p>
        </section>
      )}

      {isProcessing && <ProcessingView meeting={meeting} />}

      {isFailed && (
        <section className="card state-card failure-card">
          <div className="state-icon state-icon-red">
            <TriangleAlert size={26} />
          </div>
          <div className="eyebrow">PROCESSING FAILED</div>
          <h2>处理没有完成，但数据没有丢失</h2>
          <p className="state-desc">{meeting.error || '上次处理被中断，请重试。'}</p>
          <div className="saved-file-row">
            {hasAudio && (
              <span className="saved-file-chip">
                <Headphones size={15} /> 录音已保存{meeting.durationSec ? ` · ${formatDuration(meeting.durationSec)}` : ''}
              </span>
            )}
            {hasTranscript && (
              <span className="saved-file-chip">
                <MessageSquareText size={15} /> 已有 {meeting.transcript.length} 段转写
              </span>
            )}
          </div>
          <div className="state-actions">
            {(hasAudio || hasTranscript) && (
              <button type="button" className="btn btn-primary" onClick={regenerate} disabled={busyAction === 'regen'}>
                {busyAction === 'regen' ? <Loader2 size={16} className="spin" /> : <RotateCcw size={16} />} 重试处理
              </button>
            )}
            {hasAudio && asrReady && (
              <button type="button" className="btn btn-outline" onClick={() => setConfirm('retranscribe')} disabled={busyAction === 'retranscribe'}>
                <RefreshCw size={16} /> 重新转写完整录音
              </button>
            )}
            {hasAudio && !asrReady && (
              <button type="button" className="btn btn-outline" onClick={openSettings}>
                <Sparkles size={16} /> 配置转写服务
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => setConfirm('rerecord')}>
              <Video size={16} /> 重新录制
            </button>
          </div>
          <p className="state-hint">重试会优先复用已保存的录音与实时转写；若失败原因是转写服务不可用，请先配置服务或稍后再试。</p>
        </section>
      )}

      {isRecorded && !hasTranscript && (
        <section className="card state-card">
          <div className="state-icon state-icon-amber">
            <Headphones size={26} />
          </div>
          <div className="eyebrow">RECORDED</div>
          <h2>录音已保存，等待转写</h2>
          <p className="state-desc">
            音频已保存在这台电脑上，尚未生成文字稿与纪要。
            {asrReady ? '转写服务已就绪，现在可以把录音转成文字并生成纪要。' : '配置语音转写服务后，可把录音转成文字并生成纪要；录音不会离开本机。'}
          </p>
          <div className="saved-file-row">
            <span className="saved-file-chip">
              <Headphones size={15} /> 录音已保存{meeting.durationSec ? ` · ${formatDuration(meeting.durationSec)}` : ''}
            </span>
          </div>
          <div className="state-actions">
            {asrReady ? (
              <button type="button" className="btn btn-primary" onClick={regenerate} disabled={busyAction === 'regen'}>
                {busyAction === 'regen' ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />} 转写并生成纪要
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={openSettings}>
                <Sparkles size={16} /> 前往配置语音转写
              </button>
            )}
            <button type="button" className="btn btn-outline" onClick={() => setConfirm('rerecord')}>
              <Video size={16} /> 重新录制
            </button>
          </div>
          <p className="state-hint">也可以先配置基础提取模式所需的 AI 模型，让纪要更完整。转写与纪要服务均在“设置”中配置。</p>
        </section>
      )}

      {showTabs && (
        <>
          {isRecorded && hasTranscript && !meeting.minutes && (
            <div className="cta-strip">
              <div className="cta-strip-icon">
                <Sparkles size={18} />
              </div>
              <div className="cta-strip-text">
                <strong>文字稿已就绪，还差一份纪要</strong>
                <span>
                  已获得 {meeting.transcript.length} 段转写，约 {transcriptWords} 字。
                  {llmReady ? '将调用已配置的大模型提炼结构化纪要。' : '当前未配置大模型，将使用基础提取模式（仅筛选转写原句，建议人工复核）。'}
                </span>
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={regenerate} disabled={busyAction === 'regen'}>
                {busyAction === 'regen' ? <Loader2 size={15} className="spin" /> : <WandSparkles size={15} />} 生成会议纪要
              </button>
            </div>
          )}

          <div className="detail-tabs-row">
            <div className="detail-tabs" role="tablist" aria-label="会议详情视图">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'minutes'}
                className={`detail-tab ${tab === 'minutes' ? 'detail-tab-active' : ''}`}
                onClick={() => setTab('minutes')}
              >
                <FileText size={16} /> 智能纪要
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'transcript'}
                className={`detail-tab ${tab === 'transcript' ? 'detail-tab-active' : ''}`}
                onClick={() => setTab('transcript')}
              >
                <MessageSquareText size={16} /> 全文转写 <span className="tab-count">{meeting.transcript.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'audio'}
                className={`detail-tab ${tab === 'audio' ? 'detail-tab-active' : ''}`}
                onClick={() => setTab('audio')}
                disabled={!hasAudio}
                title={hasAudio ? undefined : '本次会议没有保存录音'}
              >
                <Headphones size={16} /> 录音回放
              </button>
            </div>
            <div className="tabs-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={regenerate} disabled={busyAction === 'regen' || !hasTranscript}>
                {busyAction === 'regen' ? <Loader2 size={15} className="spin" /> : <WandSparkles size={15} />} 重新生成纪要
              </button>
              {hasAudio && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm('retranscribe')} disabled={busyAction === 'retranscribe'}>
                  <RefreshCw size={15} /> 重新转写
                </button>
              )}
            </div>
          </div>

          {tab === 'minutes' && (
            <>
              {meeting.error && meeting.minutes && (
                <div className="notice notice-warn">
                  <TriangleAlert size={16} />
                  <span>{meeting.error}</span>
                </div>
              )}
              {meeting.minutes ? (
                <MinutesView
                  meeting={meeting}
                  minutes={meeting.minutes}
                  llmReady={llmReady}
                  busy={busyAction === 'regen'}
                  onRegenerate={regenerate}
                  onOpenSettings={openSettings}
                />
              ) : (
                <section className="card state-card state-card-compact">
                  <div className="state-icon state-icon-coral">
                    <Sparkles size={24} />
                  </div>
                  <h2>还没有生成纪要</h2>
                  <p className="state-desc">文字稿已准备好，点击下方按钮生成结构化纪要。{llmReady ? '' : '当前未配置大模型，将使用基础提取模式。'}</p>
                  <div className="state-actions">
                    <button type="button" className="btn btn-primary" onClick={regenerate} disabled={busyAction === 'regen'}>
                      <Sparkles size={16} /> 生成会议纪要
                    </button>
                  </div>
                </section>
              )}
            </>
          )}

          {tab === 'transcript' && (
            <section className="card transcript-card">
              <div className="transcript-head">
                <div>
                  <div className="eyebrow">FULL TRANSCRIPT</div>
                  <h2>全文转写</h2>
                  <p>
                    共 {sortedTranscript.length} 段 · 约 {transcriptWords} 字 · 每段标明发言来源
                  </p>
                </div>
                <div className="search-box search-box-sm">
                  <Search size={15} />
                  <input
                    value={transcriptQuery}
                    onChange={(event) => setTranscriptQuery(event.target.value)}
                    placeholder="在文字稿中搜索"
                    aria-label="在文字稿中搜索"
                  />
                </div>
              </div>
              <div className="transcript-legend">
                <span className="speaker-chip speaker-remote">
                  <Radio size={12} /> 远端参会人（Teams 系统声音）
                </span>
                <span className="speaker-chip speaker-local">
                  <Mic size={12} /> 我（本机麦克风）
                </span>
                <span className="transcript-legend-note">发言人由音轨来源区分；远端多位参会人无法自动拆分。</span>
              </div>
              <TranscriptList segments={sortedTranscript} query={transcriptQuery} forceHours={forceHours} />
            </section>
          )}

          {tab === 'audio' && <AudioPlayer meetingId={meeting.id} hasAudio={hasAudio} mimeType={meeting.audioMime} durationSec={meeting.durationSec} />}
        </>
      )}

      {confirm && (
        <Modal
          eyebrow={confirm === 'delete' ? 'DELETE RECORD' : confirm === 'retranscribe' ? 'RETRANSCRIBE' : 'RE-RECORD'}
          title={confirmCopy[confirm].title}
          onClose={() => setConfirm(null)}
          width={500}
          footer={
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirm(null)}>
                取消
              </button>
              <button type="button" className={`btn ${confirmCopy[confirm].danger ? 'btn-danger' : 'btn-primary'}`} onClick={runConfirm}>
                {confirmCopy[confirm].action}
              </button>
            </>
          }
        >
          <p className="confirm-text">{confirmCopy[confirm].body}</p>
        </Modal>
      )}
    </div>
  );
}
