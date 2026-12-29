import { useMemo, useState, type FormEvent } from 'react';
import { CalendarPlus, Loader2 } from 'lucide-react';
import type { Meeting } from '../../shared/types';
import { api, errorText } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Modal } from './Modal';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function toDateInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function toTimeInput(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function nextQuarterSlot(): { date: string; start: string; end: string } {
  const start = new Date();
  start.setSeconds(0, 0);
  const minutes = start.getMinutes();
  start.setMinutes(Math.ceil((minutes + 1) / 15) * 15);
  const end = new Date(start.getTime() + 30 * 60_000);
  return { date: toDateInput(start), start: toTimeInput(start), end: toTimeInput(end) };
}

interface Props {
  onClose: () => void;
  onCreated?: (meeting: Meeting) => void;
}

export function AddMeetingModal({ onClose, onCreated }: Props) {
  const { upsertMeeting, notify } = useApp();
  const slot = useMemo(nextQuarterSlot, []);
  const [subject, setSubject] = useState('');
  const [date, setDate] = useState(slot.date);
  const [startTime, setStartTime] = useState(slot.start);
  const [endTime, setEndTime] = useState(slot.end);
  const [joinUrl, setJoinUrl] = useState('');
  const [attendees, setAttendees] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (!subject.trim()) {
      setError('请填写会议主题');
      return;
    }
    const start = new Date(`${date}T${startTime}:00`);
    const end = new Date(`${date}T${endTime}:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      setError('请填写有效的会议日期与时间');
      return;
    }
    if (end.getTime() <= start.getTime()) {
      setError('结束时间必须晚于开始时间');
      return;
    }
    setBusy(true);
    try {
      const meeting = await api.meetings.create({
        subject: subject.trim(),
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        joinUrl: joinUrl.trim() || undefined,
        attendees: attendees
          .split(/[,，;；\n]/)
          .map((item) => item.trim())
          .filter(Boolean),
        source: 'manual'
      });
      upsertMeeting(meeting);
      notify('会议已加入日程', 'success');
      onCreated?.(meeting);
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      eyebrow="NEW MEETING"
      title="添加会议"
      subtitle="手动添加一场要记录的会议；也可以直接去录音室快速开始。"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button type="submit" form="add-meeting-form" className="btn btn-primary" disabled={busy}>
            {busy ? <Loader2 size={16} className="spin" /> : <CalendarPlus size={16} />}
            {busy ? '正在保存…' : '添加会议'}
          </button>
        </>
      }
    >
      <form id="add-meeting-form" className="form-stack" onSubmit={submit}>
        <label className="field">
          <span className="field-label">会议主题</span>
          <input
            className="input"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="例如：B 项目周会 / 系泊方案评审"
            maxLength={200}
            autoFocus
          />
        </label>
        <div className="form-grid form-grid-3">
          <label className="field">
            <span className="field-label">日期</span>
            <input className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">开始时间</span>
            <input className="input" type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">结束时间</span>
            <input className="input" type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} />
          </label>
        </div>
        <label className="field">
          <span className="field-label">
            Teams 会议链接 <span className="field-optional">可选</span>
          </span>
          <input
            className="input"
            value={joinUrl}
            onChange={(event) => setJoinUrl(event.target.value)}
            placeholder="https://teams.microsoft.com/l/meetup-join/..."
          />
          <span className="field-hint">填写后可从会议卡片一键打开 Teams 入会。也可在日历同步后自动获得。</span>
        </label>
        <label className="field">
          <span className="field-label">
            参会人 <span className="field-optional">可选，用逗号分隔</span>
          </span>
          <input
            className="input"
            value={attendees}
            onChange={(event) => setAttendees(event.target.value)}
            placeholder="张三, 李四, 王五"
          />
        </label>
        {error && <div className="form-error">{error}</div>}
      </form>
    </Modal>
  );
}
