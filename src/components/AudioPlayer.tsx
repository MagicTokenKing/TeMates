import { useEffect, useState } from 'react';
import { Headphones, Loader2, ShieldCheck } from 'lucide-react';
import { formatDuration } from '../../shared/format';
import { api, errorText } from '../lib/api';

interface Props {
  meetingId: string;
  hasAudio: boolean;
  mimeType?: string;
  durationSec?: number;
}

export function AudioPlayer({ meetingId, hasAudio, mimeType, durationSec }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(hasAudio);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setUrl(null);
    setError('');
    if (!hasAudio) {
      setLoading(false);
      return;
    }
    setLoading(true);
    api.app
      .readAudio(meetingId)
      .then((result) => {
        if (!active) return;
        if (!result) {
          setError('录音文件不存在或已被移除');
          setLoading(false);
          return;
        }
        const blob = new Blob([result.data], { type: result.mimeType || mimeType || 'audio/webm' });
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(errorText(err));
        setLoading(false);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [meetingId, hasAudio, mimeType]);

  return (
    <section className="card audio-card">
      <div className="audio-head">
        <div className="audio-icon">
          <Headphones size={22} />
        </div>
        <div>
          <div className="eyebrow">AUDIO PLAYBACK</div>
          <h2>会议录音</h2>
          <p>
            WebM / Opus · 32 kbps
            {durationSec ? ` · ${formatDuration(durationSec)}` : ''}
          </p>
        </div>
      </div>
      {loading ? (
        <div className="audio-loading">
          <Loader2 size={18} className="spin" /> 正在载入录音…
        </div>
      ) : error ? (
        <div className="form-error">{error}</div>
      ) : url ? (
        <audio className="audio-element" controls src={url} preload="metadata">
          当前环境不支持音频播放。
        </audio>
      ) : (
        <p className="muted-text">本次会议没有保存录音。</p>
      )}
      <div className="audio-foot">
        <ShieldCheck size={15} />
        <span>录音由系统声音回环与本机麦克风混合而成，仅保存在这台电脑上，不会上传到 GitHub 或 TeMates 服务器。</span>
      </div>
    </section>
  );
}
