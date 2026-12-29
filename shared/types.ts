export type LlmPreset = 'gateway' | 'deepseek' | 'openai' | 'qwen' | 'siliconflow' | 'ollama' | 'custom';
export type AsrPreset = 'gateway' | 'openai' | 'groq' | 'siliconflow' | 'local' | 'custom';

export interface LlmConfig {
  preset: LlmPreset;
  baseUrl: string;
  model: string;
}

export interface LocalModelOption {
  id: string;
  name: string;
}

export interface AsrConfig {
  preset: AsrPreset;
  baseUrl: string;
  model: string;
  /** BCP-47-ish language hint, or "auto". */
  language: string;
}

export interface TeamsConfig {
  msClientId: string;
  msTenantId: string;
  icsUrl: string;
}

export interface GeneralConfig {
  displayName: string;
  segmentSeconds: number;
  autoGenerateMinutes: boolean;
  /** User has acknowledged the recording-consent notice; enables one-click recording. */
  recordingConsent: boolean;
}

export interface SettingsPatch {
  llm?: Partial<LlmConfig> & { apiKey?: string; clearApiKey?: boolean };
  asr?: Partial<AsrConfig> & { apiKey?: string; clearApiKey?: boolean };
  teams?: Partial<TeamsConfig>;
  general?: Partial<GeneralConfig>;
}

export interface PublicSettings {
  llm: LlmConfig & { hasApiKey: boolean; availableModels: LocalModelOption[] };
  asr: AsrConfig & { hasApiKey: boolean; availableModels: LocalModelOption[] };
  teams: TeamsConfig & {
    msRedirectUri: string;
    graphConnected: boolean;
    graphAccount: string;
  };
  general: GeneralConfig & { dataDir: string; version: string };
}

export type AsrDraft = Partial<AsrConfig> & { apiKey?: string };
export type LlmDraft = Partial<LlmConfig> & { apiKey?: string };

export type MeetingStatus =
  | 'scheduled'
  | 'recording'
  | 'recorded'
  | 'processing'
  | 'ready'
  | 'failed';

export type MeetingSource = 'manual' | 'graph' | 'ics' | 'quick' | 'import';
export type TranscriptSource = 'remote' | 'local' | 'mixed';

export interface TranscriptSegment {
  id: string;
  startMs: number;
  endMs: number;
  source: TranscriptSource;
  speaker?: string;
  text: string;
}

export interface ActionItem {
  task: string;
  owner: string;
  dueDate: string;
  priority: 'high' | 'medium' | 'low';
}

export interface Decision {
  content: string;
  owner?: string;
}

export interface Minutes {
  generatedAt: string;
  mode: 'llm' | 'extractive';
  model?: string;
  overview: string;
  keyPoints: string[];
  decisions: Decision[];
  actionItems: ActionItem[];
  risks: string[];
  highlights: string[];
}

export type ProcessingStep = 'saving' | 'transcribing' | 'summarizing' | 'done' | 'error';

export interface ProcessingState {
  step: ProcessingStep;
  message: string;
}

export interface Meeting {
  id: string;
  subject: string;
  startTime: string;
  endTime?: string;
  durationSec?: number;
  joinUrl?: string;
  attendees: string[];
  organizer?: string;
  source: MeetingSource;
  externalId?: string;
  status: MeetingStatus;
  isSample?: boolean;
  audioFile?: string;
  audioMime?: string;
  transcript: TranscriptSegment[];
  minutes?: Minutes;
  error?: string;
  processing?: ProcessingState;
  createdAt: string;
  updatedAt: string;
}

export interface MeetingDraft {
  subject: string;
  startTime?: string;
  endTime?: string;
  joinUrl?: string;
  attendees?: string[];
  organizer?: string;
  source?: MeetingSource;
  externalId?: string;
  isSample?: boolean;
}

export interface MeetingPatch {
  subject?: string;
  startTime?: string;
  endTime?: string;
  joinUrl?: string;
  attendees?: string[];
  organizer?: string;
}

export interface ImportTranscriptInput {
  subject: string;
  startTime?: string;
  transcriptText: string;
}

export interface ChunkInput {
  meetingId: string;
  track: 'remote' | 'local';
  index: number;
  startMs: number;
  endMs: number;
  data: ArrayBuffer;
  mimeType: string;
}

export interface ChunkResult {
  ok: boolean;
  skipped?: boolean;
  text?: string;
  error?: string;
  segment?: TranscriptSegment;
}

export interface SaveRecordingInput {
  meetingId: string;
  data: ArrayBuffer;
  mimeType: string;
  durationSec: number;
}

export interface TestResult {
  ok: boolean;
  message: string;
}

export interface CalendarSyncResult {
  added: number;
  updated: number;
  total: number;
  warnings: string[];
}

export interface GraphConnectResult {
  ok: boolean;
  message: string;
  account?: string;
}

export interface AppInfo {
  version: string;
  electron: string;
  platform: string;
  isPackaged: boolean;
}

export interface ReprocessOptions {
  retranscribe?: boolean;
}

export interface TematesApi {
  settings: {
    get(): Promise<PublicSettings>;
    update(patch: SettingsPatch): Promise<PublicSettings>;
    importLocalModels(): Promise<PublicSettings>;
    importLocalAsrModels(): Promise<PublicSettings>;
    testLlm(draft?: LlmDraft): Promise<TestResult>;
    testAsr(draft?: AsrDraft): Promise<TestResult>;
  };
  meetings: {
    list(): Promise<Meeting[]>;
    get(id: string): Promise<Meeting | null>;
    create(draft: MeetingDraft): Promise<Meeting>;
    update(id: string, patch: MeetingPatch): Promise<Meeting>;
    remove(id: string): Promise<void>;
    importTranscript(input: ImportTranscriptInput): Promise<Meeting>;
    reprocess(id: string, options?: ReprocessOptions): Promise<Meeting>;
    exportMarkdown(id: string): Promise<{ ok: boolean; filePath?: string }>;
    copyMarkdown(id: string): Promise<{ ok: boolean }>;
  };
  calendar: {
    sync(): Promise<CalendarSyncResult>;
  };
  graph: {
    connect(): Promise<GraphConnectResult>;
    disconnect(): Promise<void>;
  };
  recording: {
    begin(meetingId: string): Promise<Meeting>;
    chunk(input: ChunkInput): Promise<ChunkResult>;
    save(input: SaveRecordingInput): Promise<Meeting>;
  };
  app: {
    openExternal(url: string): Promise<void>;
    openDataDir(): Promise<void>;
    enterMini(): Promise<void>;
    exitMini(): Promise<void>;
    readAudio(id: string): Promise<{ data: ArrayBuffer; mimeType: string } | null>;
    getInfo(): Promise<AppInfo>;
    onMeetingUpdated(callback: (meeting: Meeting) => void): () => void;
    onTranscriptSegment(callback: (meetingId: string, segment: TranscriptSegment) => void): () => void;
  };
}
