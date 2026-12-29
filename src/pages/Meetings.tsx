import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CalendarPlus,
  FileInput,
  FileText,
  NotebookPen,
  Plus,
  Search,
  Video,
  X
} from 'lucide-react';
import type { Meeting } from '../../shared/types';
import { formatDateShort, formatDuration, formatTime } from '../../shared/format';
import { useApp } from '../lib/app-context';
import { SOURCE_LABELS, statusLabel, truncate } from '../lib/ui';
import { AddMeetingModal } from '../components/AddMeetingModal';
import { ImportTranscriptModal } from '../components/ImportTranscriptModal';
import { SourceChip, StatusPill } from '../components/Badges';

type FilterKey = 'all' | 'ready' | 'pending' | 'scheduled' | 'failed';

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'ready', label: '已生成纪要' },
  { key: 'pending', label: '待处理' },
  { key: 'scheduled', label: '已安排' },
  { key: 'failed', label: '异常' }
];

function matchesFilter(meeting: Meeting, filter: FilterKey): boolean {
  if (filter === 'all') return true;
  if (filter === 'pending') return meeting.status === 'recorded' || meeting.status === 'processing' || meeting.status === 'recording';
  return meeting.status === filter;
}

function snippetOf(meeting: Meeting): string {
  if (meeting.minutes?.overview) return truncate(meeting.minutes.overview, 110);
  if (meeting.transcript.length > 0) return truncate(meeting.transcript[0].text, 110);
  if (meeting.status === 'recording') return '会议正在录制中，实时转写片段会陆续出现在会议详情与录音室中。';
  if (meeting.status === 'processing') return meeting.processing?.message || '正在处理录音…';
  if (meeting.status === 'failed') return meeting.error ? truncate(meeting.error, 110) : '上次处理未完成，可打开详情重试。';
  if (meeting.status === 'recorded') return '录音已保存，尚未生成纪要。可配置转写服务后重新转写，或直接生成基础纪要。';
  return meeting.joinUrl ? '已关联 Teams 会议链接，可提前进入录音室准备记录。' : '尚未开始录制，可点击右侧“开始录制”。';
}

export function MeetingsPage() {
  const { meetings } = useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState<FilterKey>('all');
  const [query, setQuery] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);

  useEffect(() => {
    if (searchParams.get('import') === '1') {
      setShowImport(true);
      const next = new URLSearchParams(searchParams);
      next.delete('import');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const counts = useMemo(() => {
    const result: Record<FilterKey, number> = { all: meetings.length, ready: 0, pending: 0, scheduled: 0, failed: 0 };
    for (const meeting of meetings) {
      if (matchesFilter(meeting, 'ready')) result.ready += 1;
      if (matchesFilter(meeting, 'pending')) result.pending += 1;
      if (matchesFilter(meeting, 'scheduled')) result.scheduled += 1;
      if (matchesFilter(meeting, 'failed')) result.failed += 1;
    }
    return result;
  }, [meetings]);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return meetings.filter((meeting) => {
      if (!matchesFilter(meeting, filter)) return false;
      if (!keyword) return true;
      const haystack = [meeting.subject, meeting.organizer ?? '', ...meeting.attendees, meeting.minutes?.overview ?? '', ...meeting.transcript.map((segment) => segment.text)]
        .join(' ')
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [meetings, filter, query]);

  const readyCount = counts.ready;

  return (
    <div className="page meetings-page">
      <header className="page-head">
        <div>
          <div className="eyebrow">LIBRARY / 会议记录</div>
          <h1>会议记录</h1>
          <p className="page-subtitle">
            共 {meetings.length} 场会议 · {readyCount} 份纪要 · 录音与文字稿仅保存在这台电脑上
          </p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn btn-outline" onClick={() => setShowImport(true)}>
            <FileInput size={16} /> 导入转写
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setShowAdd(true)}>
            <Plus size={16} /> 添加会议
          </button>
        </div>
      </header>

      <div className="library-toolbar">
        <div className="filter-tabs" role="tablist" aria-label="筛选会议">
          {FILTERS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={filter === item.key}
              className={`filter-tab ${filter === item.key ? 'filter-tab-active' : ''}`}
              onClick={() => setFilter(item.key)}
            >
              {item.label}
              <span className="filter-count">{counts[item.key]}</span>
            </button>
          ))}
        </div>
        <div className="search-box">
          <Search size={16} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索主题、参会人或转写"
            aria-label="搜索会议记录"
          />
          {query && (
            <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="清空搜索">
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card library-empty">
          <div className="empty-icon">
            {meetings.length === 0 ? <NotebookPen size={26} strokeWidth={1.6} /> : <Search size={24} strokeWidth={1.6} />}
          </div>
          <strong>{meetings.length === 0 ? '还没有会议记录' : '没有找到符合条件的会议'}</strong>
          <p>
            {meetings.length === 0
              ? '点击“开始录制”记录一场 Teams 会议，或导入已有的转写文本，让 TeMates 整理成纪要。'
              : '尝试切换筛选条件，或换一个搜索关键词。'}
          </p>
          {meetings.length === 0 ? (
            <div className="library-empty-actions">
              <button type="button" className="btn btn-primary" onClick={() => navigate('/record')}>
                <Video size={16} /> 开始录制
              </button>
              <button type="button" className="btn btn-outline" onClick={() => setShowImport(true)}>
                <FileInput size={16} /> 导入转写文本
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setShowAdd(true)}>
                <CalendarPlus size={16} /> 添加会议
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setFilter('all');
                setQuery('');
              }}
            >
              清除筛选
            </button>
          )}
        </div>
      ) : (
        <div className="meeting-list">
          {filtered.map((meeting) => (
            <article
              key={meeting.id}
              className="meeting-row"
              role="link"
              tabIndex={0}
              onClick={() => navigate(`/meetings/${meeting.id}`)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') navigate(`/meetings/${meeting.id}`);
              }}
            >
              <div className={`date-tile date-tile-lg ${meeting.status === 'recording' ? 'date-tile-live' : ''}`}>
                <span className="date-month">{new Date(meeting.startTime).getMonth() + 1}月</span>
                <span className="date-day">{formatDateShort(meeting.startTime).split('/')[1]}</span>
              </div>
              <div className="meeting-row-main">
                <div className="meeting-row-title-line">
                  <h3>{meeting.subject}</h3>
                  {meeting.isSample && <span className="sample-tag">演示数据</span>}
                  <SourceChip source={meeting.source} />
                </div>
                <div className="meeting-row-meta">
                  <span>{formatDateShort(meeting.startTime)} {formatTime(meeting.startTime)}</span>
                  {meeting.durationSec ? (
                    <>
                      <span className="meta-dot">·</span>
                      <span>{formatDuration(meeting.durationSec)}</span>
                    </>
                  ) : null}
                  <span className="meta-dot">·</span>
                  <span>{meeting.attendees.length > 0 ? `${meeting.attendees.length} 位参会人` : '未记录参会人'}</span>
                  {meeting.transcript.length > 0 && (
                    <>
                      <span className="meta-dot">·</span>
                      <span>{meeting.transcript.length} 段转写</span>
                    </>
                  )}
                </div>
                <p className="meeting-row-snippet">{snippetOf(meeting)}</p>
              </div>
              <div className="meeting-row-side">
                <StatusPill meeting={meeting} />
                <div className="meeting-row-actions">
                  {meeting.status === 'scheduled' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={(event) => {
                        event.stopPropagation();
                        navigate(`/record?meetingId=${meeting.id}`);
                      }}
                    >
                      <Video size={14} /> 开始录制
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm row-open"
                    onClick={(event) => {
                      event.stopPropagation();
                      navigate(`/meetings/${meeting.id}`);
                    }}
                  >
                    {meeting.status === 'ready' ? '查看纪要' : meeting.status === 'failed' ? '查看并重试' : '查看详情'}
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="library-footnote">
        <FileText size={14} />
        提示：会议记录支持导出为 Markdown；在会议详情页可以重新转写、重新生成纪要或删除记录。来源：{Object.values(SOURCE_LABELS).join(' / ')}
      </div>

      {showAdd && <AddMeetingModal onClose={() => setShowAdd(false)} />}
      {showImport && (
        <ImportTranscriptModal
          onClose={() => setShowImport(false)}
          onCreated={(meeting) => navigate(`/meetings/${meeting.id}`)}
        />
      )}
    </div>
  );
}
