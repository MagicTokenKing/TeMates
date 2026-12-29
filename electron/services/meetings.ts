import fs from 'node:fs';
import path from 'node:path';
import { JsonFile, ensureDir, newId } from '../lib/store';
import { splitSampleMeetings, visibleMeetings } from '../lib/samples';
import {
  extractiveMinutes,
  parseTranscriptText,
  stripEchoedPrefix,
  transcriptDurationMs
} from '../../shared/minutes';
import type {
  CalendarSyncResult,
  ChunkInput,
  ChunkResult,
  ImportTranscriptInput,
  Meeting,
  MeetingDraft,
  MeetingPatch,
  Minutes,
  ReprocessOptions,
  SaveRecordingInput,
  TranscriptSegment
} from '../../shared/types';
import type { SettingsService } from './settings';
import {
  generateMinutesWithLlm,
  isAsrConfigured,
  isLlmConfigured,
  transcribeAudio
} from './ai';
import type { GraphClient } from '../integrations/msgraph';
import { fetchIcsEvents, type CalendarEvent } from '../integrations/ics';

export type MainEventEmitter = (channel: string, ...args: unknown[]) => void;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parseIsoDate(value: string | undefined, fallback?: string): string | undefined {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
}

function sanitizeUrl(value: string | undefined): string | undefined {
  const raw = (value ?? '').trim();
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function cleanAttendees(input: unknown): string[] {
  const list = Array.isArray(input) ? input : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const name = item.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(name.slice(0, 80));
    if (result.length >= 60) break;
  }
  return result;
}

function extensionForMime(mimeType: string): string {
  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('mp4')) return 'm4a';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('mpeg')) return 'mp3';
  return 'webm';
}

function transcriptSortKey(segment: TranscriptSegment): number {
  const order = segment.source === 'remote' ? 0 : segment.source === 'local' ? 1 : 2;
  return segment.startMs * 10 + order;
}

function optionalText(value: string | undefined, max = 500): string | undefined {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return undefined;
  return text.slice(0, max);
}

export class MeetingsService {
  private readonly file: JsonFile<Meeting[]>;
  private meetings: Meeting[];
  private readonly recordingsDir: string;
  private readonly pendingChunks = new Map<string, Set<Promise<ChunkResult>>>();
  private readonly chunkFailures = new Map<string, number>();
  private readonly keepSamples = process.env.TEMATES_KEEP_SAMPLES === '1';

  constructor(
    private readonly dataDir: string,
    private readonly settings: SettingsService,
    private readonly graph: GraphClient,
    private readonly emit: MainEventEmitter
  ) {
    this.file = new JsonFile<Meeting[]>(path.join(dataDir, 'meetings.json'), () => []);
    this.recordingsDir = path.join(dataDir, 'recordings');
    ensureDir(this.recordingsDir);
    this.meetings = this.loadAndRecover();
  }

  private loadAndRecover(): Meeting[] {
    const loaded = this.file.read();
    const list = Array.isArray(loaded) ? loaded.filter((item): item is Meeting => Boolean(item && typeof item === 'object' && item.id)) : [];
    let changed = false;
    for (const meeting of list) {
      if (!Array.isArray(meeting.transcript)) {
        meeting.transcript = [];
        changed = true;
      }
      if (!Array.isArray(meeting.attendees)) {
        meeting.attendees = [];
        changed = true;
      }
      if (meeting.status === 'recording') {
        meeting.status = 'failed';
        meeting.error = '上次录制未正常结束（应用可能被关闭），录音文件未保存，请重新录制。';
        meeting.processing = { step: 'error', message: '录制被中断' };
        changed = true;
      } else if (meeting.status === 'processing') {
        meeting.status = 'failed';
        meeting.error = '上次处理被中断，录音仍然保留，可点击“重试处理”继续。';
        meeting.processing = { step: 'error', message: '处理被中断' };
        changed = true;
      }
    }
    let kept = list;
    if (process.env.TEMATES_KEEP_SAMPLES !== '1') {
      const split = splitSampleMeetings(list);
      if (split.removed.length > 0) {
        this.backupSamples(split.removed);
        kept = split.kept;
        changed = true;
      }
    }
    if (changed) this.file.write(kept);
    return kept;
  }

  /** Demo records never appear in the app: back them up and drop their audio folders. */
  private backupSamples(samples: Meeting[]): void {
    const backupFile = path.join(this.dataDir, 'sample-meetings.backup.json');
    const target = fs.existsSync(backupFile) ? `${backupFile}.${Date.now()}` : backupFile;
    try {
      fs.writeFileSync(target, JSON.stringify(samples, null, 2), 'utf8');
    } catch {
      /* a failed backup must not block removing demo records from the UI */
    }
    const root = path.resolve(this.recordingsDir);
    for (const sample of samples) {
      const dir = path.resolve(path.join(this.recordingsDir, sample.id));
      if (!dir.startsWith(root + path.sep)) continue;
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        /* ignore audio cleanup failure */
      }
    }
  }

  private persist(): void {
    this.file.write(this.meetings);
  }

  private find(id: string): Meeting | undefined {
    return this.meetings.find((meeting) => meeting.id === id);
  }

  private require(id: string): Meeting {
    const meeting = this.find(id);
    if (!meeting) throw new Error('会议记录不存在或已被删除');
    return meeting;
  }

  private touch(meeting: Meeting): void {
    meeting.updatedAt = new Date().toISOString();
  }

  private publish(meeting: Meeting): void {
    this.emit('meeting:updated', { ...meeting });
  }

  list(): Meeting[] {
    return visibleMeetings(this.meetings, this.keepSamples)
      .map((meeting) => ({ ...meeting }))
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
  }

  get(id: string): Meeting | null {
    const meeting = this.find(id);
    if (!meeting) return null;
    // Demo records stay invisible in the meeting library and transcript views.
    if (meeting.isSample && !this.keepSamples) return null;
    return { ...meeting };
  }

  create(draft: MeetingDraft): Meeting {
    const subject = optionalText(draft.subject, 200) || '未命名会议';
    const rawJoinUrl = optionalText(draft.joinUrl, 2000);
    const joinUrl = sanitizeUrl(rawJoinUrl);
    if (rawJoinUrl && !joinUrl) throw new Error('会议链接必须以 http:// 或 https:// 开头');
    const now = new Date().toISOString();
    const startTime = parseIsoDate(draft.startTime, now) ?? now;
    const endTime = parseIsoDate(draft.endTime);
    const meeting: Meeting = {
      id: newId('mtg'),
      subject,
      startTime,
      ...(endTime ? { endTime } : {}),
      ...(joinUrl ? { joinUrl } : {}),
      attendees: cleanAttendees(draft.attendees),
      ...(optionalText(draft.organizer, 80) ? { organizer: optionalText(draft.organizer, 80) } : {}),
      source: draft.source ?? 'manual',
      ...(draft.externalId ? { externalId: draft.externalId } : {}),
      status: 'scheduled',
      transcript: [],
      createdAt: now,
      updatedAt: now
    };
    this.meetings.push(meeting);
    this.persist();
    this.publish(meeting);
    return { ...meeting };
  }

  update(id: string, patch: MeetingPatch): Meeting {
    const meeting = this.require(id);
    if (meeting.status === 'recording') throw new Error('会议正在录制中，暂不能修改会议信息');
    if (patch.subject !== undefined) {
      const subject = optionalText(patch.subject, 200);
      if (!subject) throw new Error('会议主题不能为空');
      meeting.subject = subject;
    }
    if (patch.startTime !== undefined) {
      const start = parseIsoDate(patch.startTime);
      if (!start) throw new Error('会议开始时间格式不正确');
      meeting.startTime = start;
    }
    if (patch.endTime !== undefined) {
      if (!patch.endTime.trim()) delete meeting.endTime;
      else {
        const end = parseIsoDate(patch.endTime);
        if (!end) throw new Error('会议结束时间格式不正确');
        meeting.endTime = end;
      }
    }
    if (patch.joinUrl !== undefined) {
      const raw = patch.joinUrl.trim();
      if (!raw) delete meeting.joinUrl;
      else {
        const joinUrl = sanitizeUrl(raw);
        if (!joinUrl) throw new Error('会议链接必须以 http:// 或 https:// 开头');
        meeting.joinUrl = joinUrl;
      }
    }
    if (patch.attendees !== undefined) meeting.attendees = cleanAttendees(patch.attendees);
    if (patch.organizer !== undefined) {
      const organizer = optionalText(patch.organizer, 80);
      if (organizer) meeting.organizer = organizer;
      else delete meeting.organizer;
    }
    this.touch(meeting);
    this.persist();
    this.publish(meeting);
    return { ...meeting };
  }

  remove(id: string): void {
    const index = this.meetings.findIndex((meeting) => meeting.id === id);
    if (index < 0) throw new Error('会议记录不存在或已被删除');
    this.meetings.splice(index, 1);
    this.persist();
    const dir = path.join(this.recordingsDir, id);
    // Only delete inside our own recordings directory, and only this meeting's folder.
    const resolved = path.resolve(dir);
    if (resolved.startsWith(path.resolve(this.recordingsDir) + path.sep)) {
      try {
        fs.rmSync(resolved, { recursive: true, force: true });
      } catch {
        /* audio cleanup failure should not block deleting the record */
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Recording                                                              */
  /* ---------------------------------------------------------------------- */

  beginRecording(meetingId: string): Meeting {
    const meeting = this.require(meetingId);
    if (meeting.status === 'recording' || meeting.status === 'processing') {
      throw new Error('该会议正在录制或处理中，请等待完成');
    }
    meeting.status = 'recording';
    delete meeting.audioFile;
    delete meeting.audioMime;
    delete meeting.durationSec;
    delete meeting.minutes;
    delete meeting.error;
    delete meeting.processing;
    meeting.transcript = [];
    this.chunkFailures.delete(meetingId);
    this.touch(meeting);
    this.persist();
    this.publish(meeting);
    return { ...meeting };
  }

  handleChunk(input: ChunkInput): Promise<ChunkResult> {
    const meeting = this.find(input.meetingId);
    if (!meeting) return Promise.resolve({ ok: false, error: '会议记录不存在或已被删除' });
    if (meeting.status !== 'recording') return Promise.resolve({ ok: false, error: '会议不在录制状态' });
    const asr = this.settings.getAsrRuntime();
    if (!isAsrConfigured(asr)) return Promise.resolve({ ok: false, error: '未配置语音转写服务' });
    // Local faster-whisper reloads the model per call, so it only transcribes the full recording at the end.
    if (asr.preset === 'local') return Promise.resolve({ ok: true, skipped: true, text: '' });

    let task!: Promise<ChunkResult>;
    task = (async (): Promise<ChunkResult> => {
      try {
        const buffer = Buffer.isBuffer(input.data)
          ? input.data
          : input.data instanceof ArrayBuffer
            ? Buffer.from(input.data)
            : Buffer.from(input.data as unknown as Uint8Array);
        if (buffer.length === 0) return { ok: true, skipped: true, text: '' };
        const extension = extensionForMime(input.mimeType);
        const latest = this.find(input.meetingId);
        const previousSegments = (latest?.transcript ?? [])
          .filter((segment) => segment.source === input.track)
          .sort((a, b) => a.startMs - b.startMs)
          .slice(-2);
        const previousText = previousSegments.map((segment) => segment.text).join('');
        const prompt = previousText.slice(-160);
        const raw = (
          await transcribeAudio(asr, buffer, input.mimeType || 'audio/webm', `segment-${input.track}-${input.index}.${extension}`, prompt)
        )
          .replace(/\s+/g, ' ')
          .trim();
        const text = stripEchoedPrefix(previousSegments[previousSegments.length - 1]?.text ?? '', raw);
        if (!text) return { ok: true, skipped: true, text: '' };
        const current = this.find(input.meetingId);
        // A last-moment live chunk may finish after saveRecording switched the
        // meeting to "processing"; finalizeRecording awaits these chunks before
        // building minutes, so accept segments while processing as well.
        if (!current || (current.status !== 'recording' && current.status !== 'processing')) {
          return { ok: false, error: '会议已结束录制，忽略迟到的转写片段' };
        }
        const speaker = input.track === 'remote' ? '远端参会人' : this.settings.getRuntime().general.displayName || '我（本机）';
        const segment: TranscriptSegment = {
          id: `live-${input.track}-${input.index}`,
          startMs: Math.max(0, Math.round(input.startMs)),
          endMs: Math.max(0, Math.round(input.endMs)),
          source: input.track,
          speaker,
          text
        };
        const existingIndex = current.transcript.findIndex((item) => item.id === segment.id);
        if (existingIndex >= 0) current.transcript[existingIndex] = segment;
        else current.transcript.push(segment);
        current.transcript.sort((a, b) => transcriptSortKey(a) - transcriptSortKey(b));
        this.touch(current);
        this.persist();
        this.emit('transcript:segment', current.id, { ...segment });
        this.publish(current);
        return { ok: true, text, segment: { ...segment } };
      } catch (error) {
        this.chunkFailures.set(input.meetingId, (this.chunkFailures.get(input.meetingId) ?? 0) + 1);
        return { ok: false, error: errorMessage(error) };
      } finally {
        this.pendingChunks.get(input.meetingId)?.delete(task);
      }
    })();

    let set = this.pendingChunks.get(input.meetingId);
    if (!set) {
      set = new Set();
      this.pendingChunks.set(input.meetingId, set);
    }
    set.add(task);
    return task;
  }

  saveRecording(input: SaveRecordingInput): Meeting {
    const meeting = this.find(input.meetingId);
    if (!meeting) throw new Error('会议记录不存在或已被删除');
    if (meeting.status !== 'recording') throw new Error('会议不在录制状态，无法保存录音');
    const buffer = Buffer.isBuffer(input.data)
      ? input.data
      : input.data instanceof ArrayBuffer
        ? Buffer.from(input.data)
        : Buffer.from(input.data as unknown as Uint8Array);
    if (buffer.length === 0) throw new Error('录音数据为空，保存失败');

    const dir = path.join(this.recordingsDir, meeting.id);
    ensureDir(dir);
    const extension = extensionForMime(input.mimeType);
    const fileName = `audio.${extension}`;
    for (const existing of fs.readdirSync(dir)) {
      if (/^audio\./.test(existing) && existing !== fileName) {
        try {
          fs.unlinkSync(path.join(dir, existing));
        } catch {
          /* ignore stale audio cleanup failure */
        }
      }
    }
    fs.writeFileSync(path.join(dir, fileName), buffer);

    meeting.audioFile = fileName;
    meeting.audioMime = input.mimeType || 'audio/webm';
    meeting.durationSec = Math.max(1, Math.min(86_400, Math.round(Number(input.durationSec) || 1)));
    meeting.status = 'processing';
    meeting.processing = { step: 'saving', message: '录音已保存，准备处理…' };
    delete meeting.error;
    this.touch(meeting);
    this.persist();
    this.publish(meeting);

    void this.finalizeRecording(meeting.id, { manual: false });
    return { ...meeting };
  }

  /* ---------------------------------------------------------------------- */
  /* Transcript import & processing pipeline                                */
  /* ---------------------------------------------------------------------- */

  importTranscript(input: ImportTranscriptInput): Meeting {
    const subject = optionalText(input.subject, 200);
    if (!subject) throw new Error('请填写会议主题');
    const text = (input.transcriptText ?? '').trim();
    if (text.length < 10) throw new Error('请粘贴会议转写文本（至少 10 个字符）');
    const transcript = parseTranscriptText(text);
    if (transcript.length === 0) throw new Error('未能从文本中解析出有效的转写内容');
    const now = new Date().toISOString();
    const startTime = parseIsoDate(input.startTime, now) ?? now;
    const durationMs = transcriptDurationMs(transcript);
    const meeting: Meeting = {
      id: newId('mtg'),
      subject,
      startTime,
      source: 'import',
      status: 'processing',
      processing: { step: 'summarizing', message: '已导入转写，正在生成纪要…' },
      transcript,
      ...(durationMs > 0 ? { durationSec: Math.max(1, Math.round(durationMs / 1000)) } : {}),
      attendees: cleanAttendees(
        [...new Set(transcript.map((segment) => segment.speaker).filter((name): name is string => Boolean(name)))].filter(
          (name) => !/^(远端参会人|我（本机）|发言人)$/.test(name)
        )
      ),
      createdAt: now,
      updatedAt: now
    };
    this.meetings.push(meeting);
    this.persist();
    this.publish(meeting);
    void this.finalizeRecording(meeting.id, { manual: true });
    return { ...meeting };
  }

  reprocess(id: string, options: ReprocessOptions = {}): Meeting {
    const meeting = this.require(id);
    if (meeting.status === 'recording' || meeting.status === 'processing') {
      throw new Error('该会议正在录制或处理中，请稍候');
    }
    if (options.retranscribe && !meeting.audioFile) {
      throw new Error('没有保存的录音文件，无法重新转写；可导入转写文本或重新录制');
    }
    if (!meeting.audioFile && meeting.transcript.length === 0) {
      throw new Error('没有可处理的录音或转写内容，请先录制会议');
    }
    meeting.status = 'processing';
    meeting.processing = {
      step: options.retranscribe ? 'transcribing' : 'summarizing',
      message: options.retranscribe ? '正在重新转写录音…' : '已加入处理队列，准备生成纪要…'
    };
    delete meeting.error;
    this.touch(meeting);
    this.persist();
    this.publish(meeting);
    void this.finalizeRecording(id, { manual: true, retranscribe: Boolean(options.retranscribe) });
    return { ...meeting };
  }

  private setProcessing(meetingId: string, step: NonNullable<Meeting['processing']>['step'], message: string): Meeting | null {
    const meeting = this.find(meetingId);
    if (!meeting) return null;
    meeting.processing = { step, message };
    this.touch(meeting);
    this.persist();
    this.publish(meeting);
    return meeting;
  }

  private async finalizeRecording(meetingId: string, options: { manual: boolean; retranscribe?: boolean }): Promise<void> {
    // Wait for any live chunk transcriptions that were still in flight at stop time.
    const pending = [...(this.pendingChunks.get(meetingId) ?? [])];
    if (pending.length > 0) await Promise.allSettled(pending);

    let meeting = this.find(meetingId);
    if (!meeting) return;

    const warnings: string[] = [];
    try {
      const runtime = this.settings.getRuntime();
      const asr = runtime.asr;
      const failedChunks = this.chunkFailures.get(meetingId) ?? 0;
      const shouldTranscribeWhole = Boolean(options.retranscribe) || meeting.transcript.length === 0 || failedChunks > 0;

      if (shouldTranscribeWhole && meeting.audioFile) {
        if (isAsrConfigured(asr)) {
          const hadPartial = meeting.transcript.length > 0;
          this.setProcessing(
            meetingId,
            'transcribing',
            options.retranscribe
              ? '正在重新转写完整录音…'
              : hadPartial
                ? '部分实时片段识别失败，正在重新转写完整录音…'
                : '正在转写录音，请稍候…'
          );
          try {
            const filePath = path.join(this.recordingsDir, meetingId, meeting.audioFile);
            const audio = fs.readFileSync(filePath);
            const language = asr.language || 'auto';
            const text = (
              await transcribeAudio(asr, audio, meeting.audioMime || 'audio/webm', meeting.audioFile)
            )
              .replace(/[ \t]+/g, ' ')
              .trim();
            const current = this.find(meetingId);
            if (!current) return;
            current.transcript =
              text.length > 0
                ? [
                    {
                      id: `full-${Date.now()}`,
                      startMs: 0,
                      endMs: (current.durationSec ?? 0) * 1000,
                      source: 'mixed',
                      text
                    }
                  ]
                : [];
            if (current.transcript.length === 0) {
              warnings.push('语音转写没有返回任何文字，可能是录音为静音或转写服务未识别到语音');
            }
            this.chunkFailures.delete(meetingId);
            this.touch(current);
            this.persist();
            this.publish(current);
            meeting = current;
          } catch (error) {
            const message = errorMessage(error);
            if (meeting.transcript.length === 0) throw new Error(message);
            warnings.push(`完整录音转写失败（${message}），当前纪要将基于已有 ${meeting.transcript.length} 段实时转写`);
          }
        } else if (meeting.transcript.length === 0) {
          meeting.status = 'recorded';
          delete meeting.processing;
          delete meeting.error;
          this.touch(meeting);
          this.persist();
          this.publish(meeting);
          return;
        }
      }

      meeting = this.find(meetingId);
      if (!meeting) return;
      if (meeting.transcript.length === 0) {
        meeting.status = 'recorded';
        delete meeting.processing;
        meeting.error = warnings.join(' ') || undefined;
        if (!meeting.error) delete meeting.error;
        this.touch(meeting);
        this.persist();
        this.publish(meeting);
        return;
      }

      if (!options.manual && !runtime.general.autoGenerateMinutes) {
        meeting.status = 'recorded';
        delete meeting.processing;
        this.touch(meeting);
        this.persist();
        this.publish(meeting);
        return;
      }

      this.setProcessing(meetingId, 'summarizing', '正在生成会议纪要…');
      meeting = this.find(meetingId);
      if (!meeting) return;

      const llm = this.settings.getLlmRuntime();
      let minutes: Minutes;
      if (isLlmConfigured(llm)) {
        try {
          minutes = await generateMinutesWithLlm(llm, { ...meeting, transcript: [...meeting.transcript] });
        } catch (error) {
          warnings.push(`AI 纪要生成失败（${errorMessage(error)}），已降级为基础提取模式`);
          minutes = extractiveMinutes(meeting.transcript);
        }
      } else {
        minutes = extractiveMinutes(meeting.transcript);
      }

      const finalMeeting = this.find(meetingId);
      if (!finalMeeting) return;
      finalMeeting.minutes = minutes;
      finalMeeting.status = 'ready';
      finalMeeting.processing = { step: 'done', message: '纪要已生成' };
      if (warnings.length > 0) finalMeeting.error = warnings.join(' ');
      else delete finalMeeting.error;
      this.touch(finalMeeting);
      this.persist();
      this.publish(finalMeeting);
    } catch (error) {
      const message = errorMessage(error);
      const failed = this.find(meetingId);
      if (!failed) return;
      failed.status = 'failed';
      failed.error = [message, ...warnings].join(' ');
      failed.processing = { step: 'error', message: '处理失败' };
      this.touch(failed);
      this.persist();
      this.publish(failed);
    } finally {
      this.chunkFailures.delete(meetingId);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Calendar sync                                                          */
  /* ---------------------------------------------------------------------- */

  async syncCalendar(): Promise<CalendarSyncResult> {
    const runtime = this.settings.getRuntime();
    const warnings: string[] = [];
    let added = 0;
    let updated = 0;
    let total = 0;

    const applyEvents = (events: CalendarEvent[], source: 'ics' | 'graph'): void => {
      const fetchedIds = new Set<string>();
      const now = new Date().toISOString();
      for (const event of events) {
        fetchedIds.add(event.externalId);
        total += 1;
        const existing = this.meetings.find((meeting) => meeting.source === source && meeting.externalId === event.externalId);
        if (existing) {
          if (existing.status !== 'scheduled') continue; // Never overwrite a recorded meeting.
          const joinUrl = sanitizeUrl(event.joinUrl);
          const before = JSON.stringify([
            existing.subject,
            existing.startTime,
            existing.endTime,
            existing.joinUrl,
            existing.attendees,
            existing.organizer
          ]);
          existing.subject = event.subject;
          existing.startTime = event.startTime;
          if (event.endTime) existing.endTime = event.endTime;
          else delete existing.endTime;
          if (joinUrl) existing.joinUrl = joinUrl;
          else delete existing.joinUrl;
          existing.attendees = cleanAttendees(event.attendees);
          if (event.organizer) existing.organizer = event.organizer;
          else delete existing.organizer;
          const after = JSON.stringify([
            existing.subject,
            existing.startTime,
            existing.endTime,
            existing.joinUrl,
            existing.attendees,
            existing.organizer
          ]);
          if (before !== after) {
            updated += 1;
            existing.updatedAt = now;
            this.publish(existing);
          }
        } else {
          const meeting: Meeting = {
            id: newId('mtg'),
            subject: event.subject,
            startTime: event.startTime,
            ...(event.endTime ? { endTime: event.endTime } : {}),
            ...(sanitizeUrl(event.joinUrl) ? { joinUrl: sanitizeUrl(event.joinUrl) } : {}),
            attendees: cleanAttendees(event.attendees),
            ...(event.organizer ? { organizer: event.organizer } : {}),
            source,
            externalId: event.externalId,
            status: 'scheduled',
            transcript: [],
            createdAt: now,
            updatedAt: now
          };
          this.meetings.push(meeting);
          added += 1;
          this.publish(meeting);
        }
      }
      // Remove stale scheduled meetings from this source (cancelled or moved out of window).
      const beforeCount = this.meetings.length;
      this.meetings = this.meetings.filter(
        (meeting) => !(meeting.source === source && meeting.status === 'scheduled' && meeting.externalId && !fetchedIds.has(meeting.externalId))
      );
      if (this.meetings.length !== beforeCount) this.persist();
    };

    if (runtime.teams.icsUrl) {
      try {
        const events = await fetchIcsEvents(runtime.teams.icsUrl);
        applyEvents(events, 'ics');
      } catch (error) {
        warnings.push(errorMessage(error));
      }
    }

    const graphStatus = this.graph.getStatus();
    if (graphStatus.connected) {
      try {
        const events = await this.graph.fetchCalendar({
          clientId: runtime.teams.msClientId,
          tenantId: runtime.teams.msTenantId,
          redirectUri: 'http://localhost:53682/callback'
        });
        applyEvents(events, 'graph');
      } catch (error) {
        warnings.push(errorMessage(error));
      }
    }

    if (!runtime.teams.icsUrl && !graphStatus.connected) {
      warnings.push('尚未配置 Teams 日历：请在“设置”中连接 Microsoft Graph，或填写 Outlook ICS 订阅地址');
    }

    this.persist();
    return { added, updated, total, warnings };
  }

  /* ---------------------------------------------------------------------- */
  /* Audio access                                                           */
  /* ---------------------------------------------------------------------- */

  readAudio(id: string): { data: Buffer; mimeType: string } | null {
    const meeting = this.find(id);
    if (!meeting?.audioFile) return null;
    const filePath = path.join(this.recordingsDir, id, meeting.audioFile);
    if (!fs.existsSync(filePath)) return null;
    return { data: fs.readFileSync(filePath), mimeType: meeting.audioMime || 'audio/webm' };
  }
}
