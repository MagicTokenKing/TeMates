import { useMemo, useState, type FormEvent } from 'react';
import { FileText, Loader2, Sparkles } from 'lucide-react';
import type { Meeting } from '../../shared/types';
import { api, errorText } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Modal } from './Modal';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

interface Props {
  onClose: () => void;
  onCreated?: (meeting: Meeting) => void;
}

const PLACEHOLDER = `[00:00] 主持人：今天主要确认三件事：交付节点、测试安排和上线风险。
[00:18] 张三：测试环境本周五前准备好，我负责跟进。
[00:35] 李四：上线时间建议定在下周三，前提是回归测试全部通过。`;

export function ImportTranscriptModal({ onClose, onCreated }: Props) {
  const { upsertMeeting, notify } = useApp();
  const initial = useMemo(() => {
    const now = new Date();
    return {
      date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      time: `${pad(now.getHours())}:${pad(now.getMinutes())}`
    };
  }, []);
  const [subject, setSubject] = useState('');
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (!subject.trim()) {
      setError('请填写会议主题');
      return;
    }
    if (text.trim().length < 10) {
      setError('请粘贴会议转写文本（至少 10 个字符）');
      return;
    }
    const start = new Date(`${date}T${time || '00:00'}:00`);
    if (Number.isNaN(start.getTime())) {
      setError('请填写有效的会议日期与时间');
      return;
    }
    setBusy(true);
    try {
      const meeting = await api.meetings.importTranscript({
        subject: subject.trim(),
        startTime: start.toISOString(),
        transcriptText: text
      });
      upsertMeeting(meeting);
      notify('转写已导入，正在生成会议纪要', 'success');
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
      eyebrow="IMPORT TRANSCRIPT"
      title="导入转写文本"
      subtitle="把已有的会议文字稿（Teams 录制转写、速记稿等）交给 TeMates 生成结构化纪要。"
      onClose={onClose}
      width={700}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button type="submit" form="import-transcript-form" className="btn btn-primary" disabled={busy}>
            {busy ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
            {busy ? '正在导入…' : '导入并生成纪要'}
          </button>
        </>
      }
    >
      <form id="import-transcript-form" className="form-stack" onSubmit={submit}>
        <div className="form-grid form-grid-3">
          <label className="field field-span-1">
            <span className="field-label">会议主题</span>
            <input
              className="input"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              placeholder="例如：系泊方案评审会"
              maxLength={200}
              autoFocus
            />
          </label>
          <label className="field">
            <span className="field-label">会议日期</span>
            <input className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">开始时间</span>
            <input className="input" type="time" value={time} onChange={(event) => setTime(event.target.value)} />
          </label>
        </div>
        <label className="field">
          <span className="field-label">转写文本</span>
          <textarea
            className="textarea textarea-lg"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={PLACEHOLDER}
            rows={10}
          />
          <span className="field-hint">
            <FileText size={13} /> 支持纯文本，也支持每行以 <code>[mm:ss] 姓名：内容</code> 开头的格式；带时间戳与发言人时，纪要引用会更准确。
          </span>
        </label>
        {error && <div className="form-error">{error}</div>}
      </form>
    </Modal>
  );
}
