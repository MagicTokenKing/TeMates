import { CalendarDays, FileText, Sparkles, Video } from 'lucide-react';
import type { Meeting, Minutes } from '../../shared/types';
import { SOURCE_LABELS, avatarTone, initialsOf, minutesModeLabel, statusLabel, statusTone } from '../lib/ui';

export function StatusPill({ meeting }: { meeting: Meeting }) {
  const tone = statusTone(meeting);
  return (
    <span className={`pill pill-${tone}`}>
      <span className={`pill-dot ${tone === 'recording' ? 'pill-dot-pulse' : ''}`} />
      {statusLabel(meeting)}
    </span>
  );
}

export function SourceChip({ source }: { source: Meeting['source'] }) {
  const Icon = source === 'graph' || source === 'ics' ? CalendarDays : source === 'import' ? FileText : Video;
  return (
    <span className="source-chip">
      <Icon size={12} />
      {SOURCE_LABELS[source]}
    </span>
  );
}

export function ModeChip({ minutes }: { minutes: Minutes }) {
  const isLlm = minutes.mode === 'llm';
  return (
    <span className={`mode-chip ${isLlm ? 'mode-chip-ai' : 'mode-chip-basic'}`}>
      <Sparkles size={12} />
      {minutesModeLabel(minutes)}
    </span>
  );
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className={`avatar avatar-${size} avatar-${avatarTone(name)}`} title={name}>
      {initialsOf(name)}
    </span>
  );
}

export function AvatarStack({ names, max = 4 }: { names: string[]; max?: number }) {
  if (names.length === 0) return <span className="muted-text">未记录参会人</span>;
  const visible = names.slice(0, max);
  const rest = names.length - visible.length;
  return (
    <span className="avatar-stack" title={names.join('、')}>
      {visible.map((name) => (
        <Avatar key={name} name={name} size="sm" />
      ))}
      {rest > 0 && <span className="avatar avatar-sm avatar-more">+{rest}</span>}
    </span>
  );
}
