import type { ActionItem, Meeting, MeetingStatus, Minutes } from '../../shared/types';

export type BadgeTone = 'neutral' | 'recording' | 'amber' | 'indigo' | 'green' | 'red' | 'muted';

export function statusLabel(meeting: Meeting): string {
  switch (meeting.status) {
    case 'scheduled':
      return '已安排';
    case 'recording':
      return '录制中';
    case 'processing':
      return '处理中';
    case 'recorded':
      return meeting.transcript.length > 0 ? '待生成纪要' : '仅录音';
    case 'ready':
      return '已生成纪要';
    case 'failed':
      return '处理异常';
    default:
      return meeting.status;
  }
}

export function statusTone(meeting: Meeting): BadgeTone {
  const map: Record<MeetingStatus, BadgeTone> = {
    scheduled: 'neutral',
    recording: 'recording',
    processing: 'indigo',
    recorded: 'amber',
    ready: 'green',
    failed: 'red'
  };
  return map[meeting.status] ?? 'neutral';
}

export const SOURCE_LABELS: Record<Meeting['source'], string> = {
  manual: '手动添加',
  graph: 'Microsoft 365 日历',
  ics: 'Outlook ICS 日历',
  quick: '快速录制',
  import: '导入转写'
};

export const PRIORITY_LABELS: Record<ActionItem['priority'], string> = {
  high: '高优先级',
  medium: '中优先级',
  low: '低优先级'
};

export function minutesModeLabel(minutes: Minutes): string {
  return minutes.mode === 'llm' ? `AI 生成${minutes.model ? ` · ${minutes.model}` : ''}` : '基础提取 · 建议人工复核';
}

export function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max).trimEnd()}…`;
}

export function isUpcoming(meeting: Meeting, now = new Date()): boolean {
  if (meeting.status !== 'scheduled') return false;
  const start = new Date(meeting.startTime).getTime();
  const end = meeting.endTime ? new Date(meeting.endTime).getTime() : start + 60 * 60 * 1000;
  return end >= now.getTime() - 10 * 60 * 1000;
}

export function sortByStartDesc(meetings: Meeting[]): Meeting[] {
  return [...meetings].sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
}

export function sortByStartAsc(meetings: Meeting[]): Meeting[] {
  return [...meetings].sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
}

export function meetingDurationSeconds(meeting: Meeting): number {
  if (meeting.durationSec && meeting.durationSec > 0) return meeting.durationSec;
  if (meeting.endTime) {
    const diff = (new Date(meeting.endTime).getTime() - new Date(meeting.startTime).getTime()) / 1000;
    return diff > 0 ? Math.round(diff) : 0;
  }
  return 0;
}

export function initialsOf(name: string): string {
  const clean = name.trim();
  if (!clean) return '?';
  if (/^(远端参会人|我（本机）|发言人|我)$/.test(clean)) return clean.startsWith('远') ? '远' : clean.startsWith('我') ? '我' : '发';
  // Chinese names: keep the last one or two characters; western names: initials.
  if (/[\u4e00-\u9fa5]/.test(clean)) return clean.slice(-2);
  const parts = clean.split(/[\s.@_-]+/).filter(Boolean);
  return (parts[0]?.[0] ?? '?').toUpperCase() + (parts[1]?.[0]?.toUpperCase() ?? '');
}

const AVATAR_TONES = ['sage', 'clay', 'indigo', 'gold', 'plum', 'teal', 'rose'];

export function avatarTone(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}
