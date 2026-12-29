import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  Clock3,
  FileInput,
  Loader2,
  NotebookPen,
  Plus,
  RefreshCw,
  Sparkles,
  Video
} from 'lucide-react';
import { api, errorText } from '../lib/api';
import { useApp } from '../lib/app-context';
import { addDays, formatLongToday, startOfWeek } from '../../shared/format';
import { AddMeetingModal } from '../components/AddMeetingModal';

const HERO_BARS = [26, 44, 60, 34, 78, 52, 90, 64, 112, 82, 58, 98, 72, 48, 86, 56, 40, 68, 46, 30, 22];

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

  const weekStart = startOfWeek(now);
  const weekEnd = addDays(weekStart, 7);
  const weekMeetings = meetings.filter((meeting) => {
    const time = new Date(meeting.startTime).getTime();
    return time >= weekStart.getTime() && time < weekEnd.getTime();
  }).length;
  const generatedCount = meetings.filter((meeting) => meeting.minutes).length;
  const recordedCount = meetings.filter((meeting) => (meeting.durationSec ?? 0) > 0).length;
  const totalSeconds = meetings.reduce((sum, meeting) => sum + (meeting.durationSec ?? 0), 0);
  const durationValue = totalSeconds >= 3600 ? (totalSeconds / 3600).toFixed(1) : String(Math.round(totalSeconds / 60));
  const durationUnit = totalSeconds >= 3600 ? '小时' : '分钟';

  const llmReady = settings !== null && Boolean(settings.llm.baseUrl) && (settings.llm.preset === 'ollama' || settings.llm.hasApiKey);
  const asrReady = settings !== null && (settings.asr.preset === 'local' || Boolean(settings.asr.baseUrl && settings.asr.hasApiKey));
  const teamsReady = Boolean(settings?.teams.graphConnected || settings?.teams.icsUrl);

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
              <CalendarClock size={16} /> 添加会议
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
            <circle cx="198" cy="138" r="120" stroke="rgba(255,255,255,0.10)" />
            <circle cx="198" cy="138" r="88" stroke="rgba(255,255,255,0.14)" />
            <circle cx="198" cy="138" r="56" stroke="rgba(255,255,255,0.18)" />
            <circle cx="198" cy="138" r="3.5" fill="#FFB3D1" />
            {HERO_BARS.map((height, index) => (
              <rect
                key={index}
                x={42 + index * 12}
                y={138 - height / 2}
                width="5.5"
                height={height}
                rx="2.75"
                fill={index % 5 === 2 ? '#FFFFFF' : '#C7C5FF'}
                opacity={index % 5 === 2 ? 0.94 : 0.86}
              />
            ))}
            <g transform="translate(138 28)">
              <rect width="124" height="28" rx="14" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.26)" />
              <circle cx="17" cy="14" r="4" fill="#FF8FA8" />
              <text x="29" y="18" fill="#FFFFFF" fontSize="11" letterSpacing="1.4" fontFamily="Times New Roman, serif">
                REC · 00:24:18
              </text>
            </g>
            <g transform="translate(30 210)">
              <rect width="152" height="30" rx="15" fill="rgba(255,255,255,0.09)" stroke="rgba(255,255,255,0.18)" />
              <text x="18" y="19" fill="#E7E5FF" fontSize="10.5" letterSpacing="1.5" fontFamily="Times New Roman, serif">
                SYSTEM AUDIO + MIC
              </text>
            </g>
          </svg>
          <div className="hero-art-caption">
            <span className="hero-live-dot" /> 双路采集 · 本地优先 · 随时导出
          </div>
        </div>
      </section>

      <section className="stats-row" aria-label="会议统计">
        <div className="stat-card">
          <div className="stat-icon stat-icon-purple">
            <CalendarClock size={19} />
          </div>
          <div>
            <div className="stat-value">{weekMeetings}</div>
            <div className="stat-label">本周会议</div>
            <div className="stat-sub">场</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon stat-icon-pink">
            <NotebookPen size={19} />
          </div>
          <div>
            <div className="stat-value">{generatedCount}</div>
            <div className="stat-label">已生成纪要</div>
            <div className="stat-sub">份</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon stat-icon-blue">
            <Video size={19} />
          </div>
          <div>
            <div className="stat-value">{recordedCount}</div>
            <div className="stat-label">已录制会议</div>
            <div className="stat-sub">场</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon stat-icon-teal">
            <Clock3 size={19} />
          </div>
          <div>
            <div className="stat-value">
              {durationValue}
              <span className="stat-unit">{durationUnit}</span>
            </div>
            <div className="stat-label">累计记录时长</div>
            <div className="stat-sub">已保存录音</div>
          </div>
        </div>
      </section>

      <section className="quick-entry-section" aria-label="常用入口">
        <div className="quick-entry-heading">
          <div>
            <div className="eyebrow">SHORTCUTS</div>
            <h2>常用入口</h2>
          </div>
          <span className="quick-entry-note">录音、转写与纪要都只保存在这台电脑上</span>
        </div>
        <div className="quick-entry-grid">
          <Link to="/record" className="quick-entry-card quick-entry-primary">
            <span className="quick-entry-icon">
              <Video size={22} />
            </span>
            <div className="quick-entry-body">
              <strong>开始录制</strong>
              <span>进入录音室，记录当前 Teams 会议的双路声音并实时转写。</span>
            </div>
            <ArrowUpRight size={19} className="quick-entry-arrow" />
          </Link>
          <Link to="/meetings?import=1" className="quick-entry-card">
            <span className="quick-entry-icon">
              <FileInput size={22} />
            </span>
            <div className="quick-entry-body">
              <strong>导入转写</strong>
              <span>粘贴已有的会议文字稿，由 TeMates 整理成结构化纪要。</span>
            </div>
            <ArrowUpRight size={19} className="quick-entry-arrow" />
          </Link>
          <Link to="/meetings" className="quick-entry-card">
            <span className="quick-entry-icon">
              <NotebookPen size={22} />
            </span>
            <div className="quick-entry-body">
              <strong>会议记录</strong>
              <span>查看全部会议的文字稿、智能纪要与录音回放，支持导出 Markdown。</span>
            </div>
            <ArrowUpRight size={19} className="quick-entry-arrow" />
          </Link>
        </div>
      </section>

      {showAdd && <AddMeetingModal onClose={() => setShowAdd(false)} />}
    </div>
  );
}
