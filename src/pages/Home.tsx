import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CalendarPlus,
  ChevronRight,
  Clock3,
  ListChecks,
  Loader2,
  NotebookPen,
  Plus,
  RefreshCw,
  Sparkles,
  Video
} from 'lucide-react';
import type { Meeting } from '../../shared/types';
import { api, errorText } from '../lib/api';
import { useApp } from '../lib/app-context';
import {
  addDays,
  formatDateShort,
  formatDuration,
  formatLongToday,
  formatMonth,
  formatTime,
  formatWeekday,
  startOfDay,
  startOfWeek
} from '../../shared/format';
import { isUpcoming, sortByStartAsc, sortByStartDesc, truncate } from '../lib/ui';
import { AddMeetingModal } from '../components/AddMeetingModal';
import { AvatarStack, StatusPill } from '../components/Badges';

const HERO_BARS = [26, 44, 60, 34, 78, 52, 90, 64, 112, 82, 58, 98, 72, 48, 86, 56, 40, 68, 46, 30, 22];
const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };

function relativeDay(iso: string, now: Date): string {
  const target = startOfDay(new Date(iso));
  const today = startOfDay(now);
  const diff = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff === 2) return '后天';
  if (diff === -1) return '昨天';
  return `${target.getMonth() + 1}月${target.getDate()}日 ${formatWeekday(iso)}`;
}

export function HomePage() {
  const { settings, meetings, refreshMeetings, refreshSettings, notify } = useApp();
  const navigate = useNavigate();
  const [showAdd, setShowAdd] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const upcoming = useMemo(() => sortByStartAsc(meetings.filter((meeting) => isUpcoming(meeting, now))), [meetings, now]);
  const next = upcoming[0];
  const recent = useMemo(() => sortByStartDesc(meetings).slice(0, 5), [meetings]);

  const weekStart = startOfWeek(now);
  const weekEnd = addDays(weekStart, 7);
  const weekMeetings = meetings.filter((meeting) => {
    const time = new Date(meeting.startTime).getTime();
    return time >= weekStart.getTime() && time < weekEnd.getTime();
  }).length;
  const generatedCount = meetings.filter((meeting) => meeting.minutes).length;
  const todoItems = useMemo(
    () =>
      sortByStartDesc(meetings)
        .flatMap((meeting) =>
          (meeting.minutes?.actionItems ?? []).map((item) => ({
            ...item,
            meetingId: meeting.id,
            meetingSubject: meeting.subject
          }))
        )
        .sort((a, b) => (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1))
        .slice(0, 6),
    [meetings]
  );
  const todoTotal = useMemo(() => meetings.reduce((sum, meeting) => sum + (meeting.minutes?.actionItems.length ?? 0), 0), [meetings]);
  const totalSeconds = meetings.reduce((sum, meeting) => sum + (meeting.durationSec ?? 0), 0);
  const durationValue = totalSeconds >= 3600 ? (totalSeconds / 3600).toFixed(1) : String(Math.round(totalSeconds / 60));
  const durationUnit = totalSeconds >= 3600 ? '小时' : '分钟';

  const llmReady = settings !== null && Boolean(settings.llm.baseUrl) && (settings.llm.preset === 'ollama' || settings.llm.hasApiKey);
  const asrReady = settings !== null && (settings.asr.preset === 'local' || Boolean(settings.asr.baseUrl && settings.asr.hasApiKey));
  const teamsReady = Boolean(settings?.teams.graphConnected || settings?.teams.icsUrl);

  const joinAndRecord = async (meeting: Meeting) => {
    if (meeting.joinUrl) {
      try {
        await api.app.openExternal(meeting.joinUrl);
      } catch (error) {
        notify(errorText(error), 'error');
        return;
      }
    }
    navigate(`/record?meetingId=${meeting.id}`);
  };

  const syncCalendar = async () => {
    if (!teamsReady) {
      navigate('/settings#teams');
      return;
    }
    setSyncing(true);
    try {
      const result = await api.calendar.sync();
      await refreshMeetings();
      await refreshSettings();
      if (result.warnings.length > 0) notify(`同步完成，但有提醒：${result.warnings[0]}`, 'info');
      else notify(`日历已同步：新增 ${result.added} 场，更新 ${result.updated} 场`, 'success');
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="page home-page">
      <header className="page-head home-head">
        <div>
          <div className="eyebrow">WORKBENCH / 工作台</div>
          <h1>会议工作台</h1>
          <p className="page-subtitle">{formatLongToday(now)} · 让每一场讨论都有迹可循</p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn btn-outline" onClick={syncCalendar} disabled={syncing}>
            {syncing ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />}
            {teamsReady ? '同步 Teams 日历' : '连接 Teams 日历'}
          </button>
          <button type="button" className="btn btn-ghost-soft" onClick={() => setShowAdd(true)}>
            <Plus size={16} /> 添加会议
          </button>
        </div>
      </header>

      <div className="home-top-grid">
        <section className="hero-card">
          <div className="hero-copy">
            <div className="eyebrow eyebrow-light">QUICK CAPTURE · 快速记录</div>
            <h2>
              把正在进行的讨论，
              <br />
              变成可执行的纪要。
            </h2>
            <p>同时记录 Teams 远端声音与本机麦克风，自动区分发言来源，会后整理出要点、决议与待办。</p>
            <div className="hero-actions">
              <Link to="/record" className="btn btn-accent btn-lg">
                <Video size={17} /> 开始录制
              </Link>
              <button type="button" className="btn btn-on-dark btn-lg" onClick={() => setShowAdd(true)}>
                <CalendarPlus size={16} /> 添加会议
              </button>
            </div>
            <ol className="hero-steps">
              <li>
                <span>01</span>捕获双路声音
              </li>
              <li>
                <span>02</span>实时分轨转写
              </li>
              <li>
                <span>03</span>生成结构化纪要
              </li>
            </ol>
          </div>
          <div className="hero-art" aria-hidden="true">
            <svg viewBox="0 0 320 270" fill="none">
              <circle cx="198" cy="138" r="120" stroke="rgba(255,247,236,0.08)" />
              <circle cx="198" cy="138" r="88" stroke="rgba(255,247,236,0.10)" />
              <circle cx="198" cy="138" r="56" stroke="rgba(255,247,236,0.12)" />
              <circle cx="198" cy="138" r="3.5" fill="#F0A07C" />
              {HERO_BARS.map((height, index) => (
                <rect
                  key={index}
                  x={42 + index * 12}
                  y={138 - height / 2}
                  width="5.5"
                  height={height}
                  rx="2.75"
                  fill={index % 5 === 2 ? '#FFF1DD' : '#E98560'}
                  opacity={index % 5 === 2 ? 0.92 : 0.88}
                />
              ))}
              <g transform="translate(138 28)">
                <rect width="124" height="28" rx="14" fill="rgba(255,247,236,0.10)" stroke="rgba(255,247,236,0.22)" />
                <circle cx="17" cy="14" r="4" fill="#F08A63" />
                <text x="29" y="18" fill="#FFF4E4" fontSize="11" letterSpacing="1.4" fontFamily="Times New Roman, serif">
                  REC · 00:24:18
                </text>
              </g>
              <g transform="translate(30 210)">
                <rect width="152" height="30" rx="15" fill="rgba(255,247,236,0.07)" stroke="rgba(255,247,236,0.14)" />
                <text x="18" y="19" fill="#D8E4DB" fontSize="10.5" letterSpacing="1.5" fontFamily="Times New Roman, serif">
                  SYSTEM AUDIO + MIC
                </text>
              </g>
            </svg>
            <div className="hero-art-caption">
              <span className="hero-live-dot" /> 双路采集 · 本地优先 · 随时导出
            </div>
          </div>
        </section>

        <section className="card next-card">
          <div className="card-heading">
            <div>
              <div className="eyebrow">UP NEXT</div>
              <h3>下一场会议</h3>
            </div>
            <Link to="/meetings" className="text-link">
              全部会议 <ArrowUpRight size={14} />
            </Link>
          </div>

          {next ? (
            <div className="next-body">
              <div className="next-time-row">
                <div className="next-time">{formatTime(next.startTime)}</div>
                <div className="next-when">
                  <span className="next-day">{relativeDay(next.startTime, now)}</span>
                  <span className="next-range">
                    {next.endTime ? `${formatTime(next.startTime)} – ${formatTime(next.endTime)}` : '时间待定'}
                  </span>
                </div>
                {new Date(next.startTime).getTime() <= now.getTime() && (
                  <span className="live-flag">
                    <span className="hero-live-dot" /> 进行中
                  </span>
                )}
              </div>
              <Link to={`/meetings/${next.id}`} className="next-subject">
                {next.subject}
              </Link>
              <div className="next-meta">
                {next.attendees.length > 0 ? (
                  <>
                    <AvatarStack names={next.attendees} max={5} />
                    <span className="meta-dot">·</span>
                    <span>{next.attendees.length} 位参会人</span>
                  </>
                ) : (
                  <span>未记录参会人</span>
                )}
              </div>
              <div className="next-actions">
                <button type="button" className="btn btn-primary btn-block" onClick={() => joinAndRecord(next)}>
                  <Video size={16} />
                  {next.joinUrl ? '加入 Teams 并录制' : '进入录音室录制'}
                  <ArrowRight size={16} />
                </button>
                <p className="next-hint">将先打开 Teams 入会，随后在录音室点击“开始录制”。</p>
              </div>
            </div>
          ) : (
            <div className="next-empty">
              <div className="empty-icon">
                <CalendarClock size={24} strokeWidth={1.6} />
              </div>
              <strong>日程是空的</strong>
              <p>同步 Teams 日历、手动添加会议，或直接开始一场快速记录。</p>
              <div className="next-empty-actions">
                <button type="button" className="btn btn-primary" onClick={syncCalendar} disabled={syncing}>
                  {syncing ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />}
                  {teamsReady ? '同步日历' : '连接 Teams 日历'}
                </button>
                <button type="button" className="btn btn-outline" onClick={() => setShowAdd(true)}>
                  <Plus size={16} /> 手动添加
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {(!asrReady || !llmReady) && (
        <div className="setup-banner">
          <div className="setup-banner-icon">
            <Sparkles size={18} />
          </div>
          <div className="setup-banner-text">
            <strong>{!asrReady ? '语音转写尚未配置' : 'AI 纪要模型尚未配置'}</strong>
            <span>
              {!asrReady
                ? '录音与基础纪要可直接使用；配置转写服务后，可获得实时字幕与完整文字稿。'
                : '仍可使用规则提取的基础纪要；配置大模型后，纪要与待办会更准确、更完整。'}
            </span>
          </div>
          <Link to="/settings" className="btn btn-outline btn-sm">
            前往设置 <ArrowRight size={14} />
          </Link>
        </div>
      )}

      <section className="stats-row" aria-label="会议统计">
        <div className="stat-card">
          <div className="stat-icon stat-icon-sage">
            <CalendarClock size={19} />
          </div>
          <div>
            <div className="stat-value">{weekMeetings}</div>
            <div className="stat-label">本周会议</div>
            <div className="stat-sub">场</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon stat-icon-coral">
            <NotebookPen size={19} />
          </div>
          <div>
            <div className="stat-value">{generatedCount}</div>
            <div className="stat-label">已生成纪要</div>
            <div className="stat-sub">份</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon stat-icon-indigo">
            <ListChecks size={19} />
          </div>
          <div>
            <div className="stat-value">{todoTotal}</div>
            <div className="stat-label">识别待办</div>
            <div className="stat-sub">项</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon stat-icon-gold">
            <Clock3 size={19} />
          </div>
          <div>
            <div className="stat-value">
              {durationValue}
              <span className="stat-unit">{durationUnit}</span>
            </div>
            <div className="stat-label">累计记录时长</div>
            <div className="stat-sub">已录制会议</div>
          </div>
        </div>
      </section>

      <div className="home-lower-grid">
        <section className="card recent-card">
          <div className="card-heading">
            <div>
              <div className="eyebrow">RECENT RECORDS</div>
              <h3>近期会议</h3>
            </div>
            <Link to="/meetings" className="text-link">
              查看全部 <ArrowUpRight size={14} />
            </Link>
          </div>
          {recent.length === 0 ? (
            <div className="recent-empty">
              <NotebookPen size={26} strokeWidth={1.5} />
              <strong>还没有会议记录</strong>
              <p>开始第一场录制，或导入已有的转写文本生成纪要。</p>
              <div className="recent-empty-actions">
                <Link to="/record" className="btn btn-primary btn-sm">
                  <Video size={15} /> 开始录制
                </Link>
                <Link to="/meetings?import=1" className="btn btn-outline btn-sm">
                  导入转写
                </Link>
              </div>
            </div>
          ) : (
            <div className="recent-list">
              {recent.map((meeting) => (
                <Link key={meeting.id} to={`/meetings/${meeting.id}`} className="recent-row">
                  <div className="date-tile">
                    <span className="date-month">{formatMonth(meeting.startTime)}</span>
                    <span className="date-day">{formatDateShort(meeting.startTime).split('/')[1]}</span>
                  </div>
                  <div className="recent-main">
                    <div className="recent-title-line">
                      <span className="recent-subject">{meeting.subject}</span>
                      {meeting.isSample && <span className="sample-tag">演示数据</span>}
                    </div>
                    <div className="recent-meta">
                      <span>{formatTime(meeting.startTime)}</span>
                      {meeting.durationSec ? (
                        <>
                          <span className="meta-dot">·</span>
                          <span>{formatDuration(meeting.durationSec)}</span>
                        </>
                      ) : null}
                      {meeting.attendees.length > 0 && (
                        <>
                          <span className="meta-dot">·</span>
                          <span>{meeting.attendees.length} 位参会人</span>
                        </>
                      )}
                      <span className="meta-dot">·</span>
                      <StatusPill meeting={meeting} />
                    </div>
                    <p className="recent-snippet">
                      {meeting.minutes?.overview
                        ? truncate(meeting.minutes.overview, 78)
                        : meeting.status === 'processing'
                          ? meeting.processing?.message || '正在整理会议内容…'
                          : meeting.status === 'scheduled'
                            ? '会议尚未开始，可提前打开录音室准备记录。'
                            : meeting.error
                              ? truncate(meeting.error, 78)
                              : '暂无会议概览。'}
                    </p>
                  </div>
                  <ChevronRight size={18} className="recent-arrow" />
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="card todo-card">
          <div className="card-heading">
            <div>
              <div className="eyebrow">ACTION ITEMS</div>
              <h3>待办事项</h3>
            </div>
            {todoTotal > 0 && <span className="todo-count">{todoTotal} 项</span>}
          </div>
          {todoItems.length === 0 ? (
            <div className="todo-empty">
              <ListChecks size={26} strokeWidth={1.5} />
              <strong>暂无待办</strong>
              <p>会议纪要生成后，识别出的行动项会自动汇总在这里。</p>
            </div>
          ) : (
            <ul className="todo-list">
              {todoItems.map((item, index) => (
                <li key={`${item.meetingId}-${index}`} className="todo-item">
                  <span className={`todo-check todo-check-${item.priority}`} aria-hidden="true" />
                  <div className="todo-content">
                    <div className="todo-task">{item.task}</div>
                    <div className="todo-meta">
                      <span className="todo-owner">{item.owner || '待定'}</span>
                      <span>{item.dueDate || '待定'}</span>
                      <span className="todo-from">{truncate(item.meetingSubject, 16)}</span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {showAdd && <AddMeetingModal onClose={() => setShowAdd(false)} />}
    </div>
  );
}
