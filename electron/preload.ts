import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  AsrDraft,
  ChunkInput,
  ChunkResult,
  ImportTranscriptInput,
  LlmDraft,
  Meeting,
  MeetingDraft,
  MeetingPatch,
  PublicSettings,
  SaveRecordingInput,
  SettingsPatch,
  TematesApi,
  TranscriptSegment
} from '../shared/types';

const api: TematesApi = {
  settings: {
    get: () => ipcRenderer.invoke('settings:get') as Promise<PublicSettings>,
    update: (patch: SettingsPatch) => ipcRenderer.invoke('settings:update', patch) as Promise<PublicSettings>,
    importLocalModels: () => ipcRenderer.invoke('settings:importModels') as Promise<PublicSettings>,
    importLocalAsrModels: () => ipcRenderer.invoke('settings:importAsrModels') as Promise<PublicSettings>,
    testLlm: (draft?: LlmDraft) => ipcRenderer.invoke('settings:testLlm', draft),
    testAsr: (draft?: AsrDraft) => ipcRenderer.invoke('settings:testAsr', draft)
  },
  meetings: {
    list: () => ipcRenderer.invoke('meetings:list') as Promise<Meeting[]>,
    get: (id: string) => ipcRenderer.invoke('meetings:get', id) as Promise<Meeting | null>,
    create: (draft: MeetingDraft) => ipcRenderer.invoke('meetings:create', draft) as Promise<Meeting>,
    update: (id: string, patch: MeetingPatch) => ipcRenderer.invoke('meetings:update', id, patch) as Promise<Meeting>,
    remove: (id: string) => ipcRenderer.invoke('meetings:remove', id) as Promise<void>,
    importTranscript: (input: ImportTranscriptInput) => ipcRenderer.invoke('meetings:importTranscript', input) as Promise<Meeting>,
    reprocess: (id: string, options?: { retranscribe?: boolean }) => ipcRenderer.invoke('meetings:reprocess', id, options) as Promise<Meeting>,
    exportMarkdown: (id: string) => ipcRenderer.invoke('meetings:exportMarkdown', id) as Promise<{ ok: boolean; filePath?: string }>,
    copyMarkdown: (id: string) => ipcRenderer.invoke('meetings:copyMarkdown', id) as Promise<{ ok: boolean }>
  },
  calendar: {
    sync: () => ipcRenderer.invoke('calendar:sync')
  },
  graph: {
    connect: () => ipcRenderer.invoke('graph:connect'),
    disconnect: () => ipcRenderer.invoke('graph:disconnect') as Promise<void>
  },
  recording: {
    begin: (meetingId: string) => ipcRenderer.invoke('recording:begin', meetingId) as Promise<Meeting>,
    chunk: (input: ChunkInput) => ipcRenderer.invoke('recording:chunk', input) as Promise<ChunkResult>,
    save: (input: SaveRecordingInput) => ipcRenderer.invoke('recording:save', input) as Promise<Meeting>
  },
  app: {
    openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url) as Promise<void>,
    openDataDir: () => ipcRenderer.invoke('app:openDataDir') as Promise<void>,
    enterMini: () => ipcRenderer.invoke('window:enterMini') as Promise<void>,
    exitMini: () => ipcRenderer.invoke('window:exitMini') as Promise<void>,
    readAudio: (id: string) => ipcRenderer.invoke('app:readAudio', id) as Promise<{ data: ArrayBuffer; mimeType: string } | null>,
    getInfo: () => ipcRenderer.invoke('app:getInfo'),
    onMeetingUpdated: (callback: (meeting: Meeting) => void) => {
      const listener = (_event: IpcRendererEvent, meeting: Meeting) => callback(meeting);
      ipcRenderer.on('meeting:updated', listener);
      return () => ipcRenderer.removeListener('meeting:updated', listener);
    },
    onTranscriptSegment: (callback: (meetingId: string, segment: TranscriptSegment) => void) => {
      const listener = (_event: IpcRendererEvent, meetingId: string, segment: TranscriptSegment) => callback(meetingId, segment);
      ipcRenderer.on('transcript:segment', listener);
      return () => ipcRenderer.removeListener('transcript:segment', listener);
    }
  }
};

contextBridge.exposeInMainWorld('temates', api);
