import type { ChunkResult } from '../../shared/types';

export interface RecordingEngineOptions {
  meetingId: string;
  segmentMs: number;
  enableLiveTranscription: boolean;
  onChunkStart?: (track: 'remote' | 'local', index: number) => void;
  onChunkResult?: (result: ChunkResult, track: 'remote' | 'local', index: number) => void;
}

export interface RecordingLevels {
  remote: number;
  local: number;
}

export interface RecordingResult {
  data: ArrayBuffer;
  mimeType: string;
  durationMs: number;
  warnings: string[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  for (const candidate of ['audio/webm;codecs=opus', 'audio/webm']) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return '';
}

function rmsLevel(analyser: AnalyserNode, buffer: Uint8Array): number {
  analyser.getByteTimeDomainData(buffer as Uint8Array<ArrayBuffer>);
  let sum = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    const value = (buffer[i] - 128) / 128;
    sum += value * value;
  }
  return Math.min(1, Math.sqrt(sum / buffer.length) * 3.4);
}

/**
 * Captures two independent audio sources:
 *  - remote: system audio loopback (Teams participants)
 *  - local:  microphone (this computer's speaker)
 *
 * The two tracks are recorded as separate 15 s segments for live, source-aware
 * transcription and mixed into one WebM/Opus file for playback.
 */
export class RecordingEngine {
  private readonly meetingId: string;
  private readonly segmentMs: number;
  private readonly enableLiveTranscription: boolean;
  private readonly options: RecordingEngineOptions;
  private mimeType = 'audio/webm';
  private mixedRecorder: MediaRecorder | null = null;
  private mixedChunks: Blob[] = [];
  private displayStream: MediaStream | null = null;
  private micStream: MediaStream | null = null;
  private remoteStream: MediaStream | null = null;
  private localStream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private remoteAnalyser: AnalyserNode | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private readonly levelBuffer = new Uint8Array(512);
  private loopPromises: Promise<void>[] = [];
  private dispatchPromises = new Set<Promise<void>>();
  private stopped = false;
  private paused = false;
  private activeStart = 0;
  private accumulatedMs = 0;
  readonly warnings: string[] = [];

  constructor(options: RecordingEngineOptions) {
    this.options = options;
    this.meetingId = options.meetingId;
    this.segmentMs = Math.max(2, options.segmentMs) * 1000;
    this.enableLiveTranscription = options.enableLiveTranscription;
  }

  /** Acquires audio sources and starts recording. Throws if neither source is available. */
  async start(): Promise<void> {
    this.mimeType = pickMimeType();

    // 1) System loopback audio via getDisplayMedia. Electron's display-media
    //    handler answers with the primary screen + audio: "loopback".
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      this.displayStream = display;
      if (display.getAudioTracks().length > 0) {
        this.remoteStream = new MediaStream(display.getAudioTracks());
      } else {
        this.warnings.push('未捕获到系统声音回环轨道，可能当前系统不支持或输出设备不可用');
        display.getTracks().forEach((track) => track.stop());
        this.displayStream = null;
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.warnings.push(`未能捕获系统声音（${reason}），将仅录制麦克风，Teams 远端声音不会被记录`);
    }

    // 2) Local microphone.
    try {
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      this.micStream = mic;
      if (mic.getAudioTracks().length > 0) this.localStream = new MediaStream(mic.getAudioTracks());
      else this.warnings.push('未检测到可用的麦克风轨道');
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.warnings.push(`未能访问麦克风（${reason}），将仅录制系统声音，本机发言不会被记录`);
    }

    if (!this.remoteStream && !this.localStream) {
      this.releaseMedia();
      throw new Error('无法获取任何音频源。请检查系统音频输出设备与麦克风权限后重试');
    }

    // 3) Mix both sources into one playback track and wire level analysers.
    const AudioContextCtor: typeof AudioContext =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const context = new AudioContextCtor();
    this.audioContext = context;
    try {
      await context.resume();
    } catch {
      /* resume may fail without a gesture; recording can still proceed */
    }
    const destination = context.createMediaStreamDestination();

    const wire = (stream: MediaStream, which: 'remote' | 'local') => {
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.65;
      source.connect(analyser);
      source.connect(destination);
      if (which === 'remote') this.remoteAnalyser = analyser;
      else this.localAnalyser = analyser;
    };
    if (this.remoteStream) wire(this.remoteStream, 'remote');
    if (this.localStream) wire(this.localStream, 'local');

    const options: MediaRecorderOptions = { audioBitsPerSecond: 32_000 };
    if (this.mimeType) options.mimeType = this.mimeType;
    this.mixedChunks = [];
    const mixed = new MediaRecorder(destination.stream, options);
    this.mixedRecorder = mixed;
    mixed.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) this.mixedChunks.push(event.data);
    };
    try {
      mixed.start();
    } catch (error) {
      this.releaseMedia();
      throw new Error(`无法启动录音：${error instanceof Error ? error.message : String(error)}`);
    }
    if (!this.mimeType) this.mimeType = mixed.mimeType || 'audio/webm';

    this.accumulatedMs = 0;
    this.activeStart = performance.now();
    this.stopped = false;
    this.paused = false;

    if (this.remoteStream) this.loopPromises.push(this.runSegmentLoop('remote', this.remoteStream));
    if (this.localStream) this.loopPromises.push(this.runSegmentLoop('local', this.localStream));
  }

  private async runSegmentLoop(track: 'remote' | 'local', stream: MediaStream): Promise<void> {
    let index = 0;
    while (!this.stopped) {
      while (this.paused && !this.stopped) await sleep(120);
      if (this.stopped) break;

      const startMs = this.elapsedMs();
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, { mimeType: this.mimeType, audioBitsPerSecond: 32_000 });
      } catch {
        break;
      }
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunks.push(event.data);
      };
      const stoppedPromise = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });
      try {
        recorder.start();
      } catch {
        break;
      }
      const segmentStart = performance.now();
      let peak = 0;
      while (!this.stopped && !this.paused && performance.now() - segmentStart < this.segmentMs) {
        await sleep(120);
        const levels = this.getLevels();
        peak = Math.max(peak, track === 'remote' ? levels.remote : levels.local);
      }
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          /* ignore */
        }
      }
      await stoppedPromise;
      const endMs = this.elapsedMs();
      const blob = new Blob(chunks, { type: this.mimeType || 'audio/webm' });
      // Skip silent segments so short live chunks do not flood the ASR service.
      const silent = peak < 0.008;
      if (this.enableLiveTranscription && !silent && blob.size > 400 && endMs > startMs) {
        const currentIndex = index;
        index += 1;
        this.queueChunk(track, currentIndex, startMs, endMs, blob);
      }
    }
  }

  private queueChunk(track: 'remote' | 'local', index: number, startMs: number, endMs: number, blob: Blob): void {
    let dispatch!: Promise<void>;
    dispatch = (async () => {
      try {
        const data = await blob.arrayBuffer();
        if (this.stopped && data.byteLength === 0) return;
        this.options.onChunkStart?.(track, index);
        // Fire the IPC call and track its completion separately. The dispatch
        // promise resolves once the invoke has been issued, so stop() can wait
        // for ordering without waiting for the ASR network round-trip.
        const invocation = window.temates.recording.chunk({
          meetingId: this.meetingId,
          track,
          index,
          startMs,
          endMs,
          data,
          mimeType: this.mimeType || 'audio/webm'
        });
        invocation
          .then((result) => this.options.onChunkResult?.(result, track, index))
          .catch((error: unknown) =>
            this.options.onChunkResult?.(
              { ok: false, error: error instanceof Error ? error.message : String(error) },
              track,
              index
            )
          );
      } catch (error) {
        this.options.onChunkResult?.(
          { ok: false, error: error instanceof Error ? error.message : String(error) },
          track,
          index
        );
      }
    })();
    this.dispatchPromises.add(dispatch);
    void dispatch.finally(() => this.dispatchPromises.delete(dispatch));
  }

  hasRemoteSource(): boolean {
    return Boolean(this.remoteStream);
  }

  hasLocalSource(): boolean {
    return Boolean(this.localStream);
  }

  getLevels(): RecordingLevels {
    return {
      remote: this.remoteAnalyser ? rmsLevel(this.remoteAnalyser, this.levelBuffer) : 0,
      local: this.localAnalyser ? rmsLevel(this.localAnalyser, this.levelBuffer) : 0
    };
  }

  elapsedMs(): number {
    if (this.stopped || this.paused || !this.activeStart) return this.accumulatedMs;
    return this.accumulatedMs + (performance.now() - this.activeStart);
  }

  isPaused(): boolean {
    return this.paused;
  }

  pause(): void {
    if (this.paused || this.stopped) return;
    this.accumulatedMs += performance.now() - this.activeStart;
    this.activeStart = 0;
    this.paused = true;
    if (this.mixedRecorder?.state === 'recording') {
      try {
        this.mixedRecorder.pause();
      } catch {
        /* ignore */
      }
    }
  }

  resume(): void {
    if (!this.paused || this.stopped) return;
    this.paused = false;
    this.activeStart = performance.now();
    if (this.mixedRecorder?.state === 'paused') {
      try {
        this.mixedRecorder.resume();
      } catch {
        /* ignore */
      }
    }
  }

  async stop(): Promise<RecordingResult> {
    if (this.stopped) throw new Error('录音已经停止');
    this.accumulatedMs = this.activeStart ? this.accumulatedMs + (performance.now() - this.activeStart) : this.accumulatedMs;
    this.activeStart = 0;
    this.paused = false;
    this.stopped = true;

    const mixed = this.mixedRecorder;
    let blob = new Blob(this.mixedChunks, { type: this.mimeType || 'audio/webm' });
    if (mixed && mixed.state !== 'inactive') {
      const stopped = new Promise<void>((resolve) => {
        mixed.onstop = () => resolve();
      });
      try {
        mixed.stop();
      } catch {
        /* ignore */
      }
      await stopped;
      blob = new Blob(this.mixedChunks, { type: this.mimeType || 'audio/webm' });
    }

    await Promise.allSettled(this.loopPromises);
    await Promise.allSettled([...this.dispatchPromises]);
    this.releaseMedia();

    const data = await blob.arrayBuffer();
    return {
      data,
      mimeType: this.mimeType || 'audio/webm',
      durationMs: this.accumulatedMs,
      warnings: [...this.warnings]
    };
  }

  /** Stops capture and discards audio (used when leaving the studio without saving). */
  async abort(): Promise<void> {
    if (this.stopped) {
      this.releaseMedia();
      return;
    }
    this.stopped = true;
    this.activeStart = 0;
    try {
      if (this.mixedRecorder && this.mixedRecorder.state !== 'inactive') this.mixedRecorder.stop();
    } catch {
      /* ignore */
    }
    await Promise.allSettled(this.loopPromises);
    this.releaseMedia();
  }

  private releaseMedia(): void {
    try {
      if (this.mixedRecorder && this.mixedRecorder.state !== 'inactive') this.mixedRecorder.stop();
    } catch {
      /* ignore */
    }
    for (const stream of [this.displayStream, this.micStream, this.remoteStream, this.localStream]) {
      try {
        stream?.getTracks().forEach((track) => track.stop());
      } catch {
        /* ignore */
      }
    }
    this.displayStream = null;
    this.micStream = null;
    this.remoteStream = null;
    this.localStream = null;
    this.remoteAnalyser = null;
    this.localAnalyser = null;
    if (this.audioContext) {
      void this.audioContext.close().catch(() => undefined);
      this.audioContext = null;
    }
  }
}
