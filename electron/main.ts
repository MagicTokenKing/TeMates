import {
  BrowserWindow,
  app,
  clipboard,
  desktopCapturer,
  dialog,
  ipcMain,
  session,
  shell,
  type DesktopCapturerSource
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { JsonFile, ensureDir } from './lib/store';
import { createSecretCodec } from './lib/secrets';
import { SettingsService } from './services/settings';
import { MeetingsService, type MainEventEmitter } from './services/meetings';
import { GraphClient } from './integrations/msgraph';
import { testAsr, testLlm } from './services/ai';
import { buildMarkdown } from '../shared/minutes';
import { formatDate } from '../shared/format';
import { MS_REDIRECT_URI } from '../shared/defaults';
import type {
  AsrDraft,
  ImportTranscriptInput,
  LlmDraft,
  MeetingDraft,
  MeetingPatch,
  ReprocessOptions,
  SaveRecordingInput,
  SettingsPatch,
  ChunkInput
} from '../shared/types';

app.setName('TeMates');

let mainWindow: BrowserWindow | null = null;
let dataDir = '';
let settingsService: SettingsService;
let meetingsService: MeetingsService;
let graphClient: GraphClient;

const broadcast: MainEventEmitter = (channel, ...args) => {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, ...args);
  }
};

function publicSettings() {
  return settingsService.getPublic(graphClient.getStatus());
}

function isTrustedWebContents(contents: Electron.WebContents | null): boolean {
  if (!contents || !mainWindow || contents !== mainWindow.webContents) return false;
  const url = contents.getURL();
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl && url.startsWith(devUrl)) return true;
  return url.startsWith('file://');
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 920,
    minWidth: 1120,
    minHeight: 740,
    show: false,
    backgroundColor: '#F5F5FA',
    title: 'TeMates',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay:
      process.platform === 'win32' || process.platform === 'linux'
        ? { color: '#F5F5FA', symbolColor: '#242424', height: 40 }
        : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Never navigate the app window to arbitrary sites; open http(s) links externally.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  const rendererUrl = devUrl ?? pathToFileURL(path.join(__dirname, '../../dist/index.html')).href;
  mainWindow.webContents.on('will-navigate', (event, url) => {
    // Allow in-app hash/route navigation only; any other location opens externally.
    if (url === rendererUrl || url.startsWith(`${rendererUrl}#`) || url.startsWith(`${rendererUrl}?`)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url) && !url.startsWith('file://')) void shell.openExternal(url);
  });

  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }
  if (process.env.TEMATES_DEVTOOLS === '1') {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }
}

function configureMediaCapture(): void {
  const ses = session.defaultSession;

  ses.setPermissionCheckHandler((webContents, permission) => {
    if (!isTrustedWebContents(webContents)) return false;
    return ['media', 'display-capture', 'audioCapture', 'videoCapture', 'clipboard-sanitized-write', 'clipboard-write'].includes(
      permission
    );
  });

  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    if (!isTrustedWebContents(webContents)) {
      callback(false);
      return;
    }
    callback(
      ['media', 'display-capture', 'audioCapture', 'videoCapture', 'clipboard-sanitized-write', 'clipboard-write'].includes(permission)
    );
  });

  // Use a fixed, trusted primary-display source for system-audio loopback so a
  // Teams call can be captured without showing an OS screen picker.
  ses.setDisplayMediaRequestHandler(
    (_request, callback) => {
      desktopCapturer
        .getSources({ types: ['screen'] })
        .then((sources: DesktopCapturerSource[]) => {
          const primary = sources.find((source) => source.id.startsWith('screen:')) ?? sources[0];
          if (!primary) {
            callback({});
            return;
          }
          callback({ video: primary, audio: 'loopback' });
        })
        .catch(() => callback({}));
    },
    { useSystemPicker: false }
  );
}

function safeFileName(input: string): string {
  return (
    input
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || '会议纪要'
  );
}

function registerIpc(): void {
  ipcMain.handle('settings:get', () => publicSettings());
  ipcMain.handle('settings:update', (_event, patch: SettingsPatch) => {
    settingsService.update(patch ?? {});
    return publicSettings();
  });
  ipcMain.handle('settings:importModels', () => {
    settingsService.importLocalModels();
    return publicSettings();
  });
  ipcMain.handle('settings:importAsrModels', async () => {
    await settingsService.importLocalAsrModels();
    return publicSettings();
  });
  ipcMain.handle('settings:testLlm', (_event, draft?: LlmDraft) => testLlm(settingsService.getLlmRuntime(draft)));
  ipcMain.handle('settings:testAsr', (_event, draft?: AsrDraft) => testAsr(settingsService.getAsrRuntime(draft)));

  ipcMain.handle('meetings:list', () => meetingsService.list());
  ipcMain.handle('meetings:get', (_event, id: string) => meetingsService.get(id));
  ipcMain.handle('meetings:create', (_event, draft: MeetingDraft) => meetingsService.create(draft));
  ipcMain.handle('meetings:update', (_event, id: string, patch: MeetingPatch) => meetingsService.update(id, patch));
  ipcMain.handle('meetings:remove', (_event, id: string) => {
    meetingsService.remove(id);
  });
  ipcMain.handle('meetings:importTranscript', (_event, input: ImportTranscriptInput) => meetingsService.importTranscript(input));
  ipcMain.handle('meetings:reprocess', (_event, id: string, options?: ReprocessOptions) => meetingsService.reprocess(id, options ?? {}));

  ipcMain.handle('meetings:exportMarkdown', async (_event, id: string) => {
    const meeting = meetingsService.get(id);
    if (!meeting) throw new Error('会议记录不存在或已被删除');
    const content = buildMarkdown(meeting);
    const defaultName = `${safeFileName(meeting.subject)}_${formatDate(meeting.startTime)}.md`;
    const defaultPath = path.join(app.getPath('documents'), defaultName);
    const options: Electron.SaveDialogOptions = {
      title: '导出会议纪要',
      defaultPath,
      filters: [{ name: 'Markdown 文档', extensions: ['md'] }]
    };
    const result = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { ok: false };
    fs.writeFileSync(result.filePath, content, 'utf8');
    return { ok: true, filePath: result.filePath };
  });

  ipcMain.handle('meetings:copyMarkdown', (_event, id: string) => {
    const meeting = meetingsService.get(id);
    if (!meeting) throw new Error('会议记录不存在或已被删除');
    clipboard.writeText(buildMarkdown(meeting));
    return { ok: true };
  });

  ipcMain.handle('calendar:sync', () => meetingsService.syncCalendar());
  ipcMain.handle('graph:connect', async () => {
    const runtime = settingsService.getRuntime();
    return graphClient.connect(
      {
        clientId: runtime.teams.msClientId,
        tenantId: runtime.teams.msTenantId,
        redirectUri: MS_REDIRECT_URI
      },
      async (url) => {
        await shell.openExternal(url);
      }
    );
  });
  ipcMain.handle('graph:disconnect', () => {
    graphClient.disconnect();
  });

  ipcMain.handle('recording:begin', (_event, meetingId: string) => meetingsService.beginRecording(meetingId));
  ipcMain.handle('recording:chunk', (_event, input: ChunkInput) => meetingsService.handleChunk(input));
  ipcMain.handle('recording:save', (_event, input: SaveRecordingInput) => meetingsService.saveRecording(input));

  ipcMain.handle('app:openExternal', async (_event, url: string) => {
    const raw = String(url ?? '').trim();
    if (!/^https?:\/\//i.test(raw)) throw new Error('仅支持打开 http/https 链接');
    await shell.openExternal(raw);
  });
  ipcMain.handle('app:openDataDir', async () => {
    await shell.openPath(dataDir);
  });
  ipcMain.handle('app:readAudio', (_event, id: string) => {
    const audio = meetingsService.readAudio(id);
    if (!audio) return null;
    const slice = audio.data.buffer.slice(audio.data.byteOffset, audio.data.byteOffset + audio.data.byteLength);
    return { data: slice, mimeType: audio.mimeType };
  });
  ipcMain.handle('app:getInfo', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    platform: process.platform,
    isPackaged: app.isPackaged
  }));
}

function bootstrap(): void {
  const baseDir = process.env.TEMATES_DATA_DIR ? path.resolve(process.env.TEMATES_DATA_DIR) : app.getPath('userData');
  dataDir = process.env.TEMATES_DATA_DIR ? baseDir : path.join(baseDir, 'data');
  ensureDir(dataDir);
  ensureDir(path.join(dataDir, 'recordings'));

  settingsService = new SettingsService(dataDir, app.getVersion());
  const codec = createSecretCodec();
  const graphTokenFile = new JsonFile<{ encrypted: string }>(path.join(dataDir, 'graph-tokens.json'), () => ({ encrypted: '' }));
  graphClient = new GraphClient(graphTokenFile, codec);
  meetingsService = new MeetingsService(dataDir, settingsService, graphClient, broadcast);

  configureMediaCapture();
  registerIpc();
  createWindow();
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    bootstrap();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
