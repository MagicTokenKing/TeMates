import { app } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildMinutesMessages,
  formatTranscriptForPrompt,
  normalizeLlmMinutes,
  truncateTranscript,
  type ChatMessage
} from '../../shared/minutes';
import type { Meeting, Minutes, TestResult } from '../../shared/types';
import type { RuntimeAiConfig, RuntimeAsrConfig } from './settings';

/* -------------------------------------------------------------------------- */
/* HTTP helpers                                                               */
/* -------------------------------------------------------------------------- */

function apiEndpoint(baseUrl: string, suffix: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  if (!base) throw new Error('未填写服务地址（Base URL）');
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new Error(`服务地址格式不正确：${baseUrl}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('服务地址必须以 http:// 或 https:// 开头');
  }
  if (base.endsWith(suffix)) return base;
  return `${base}${suffix}`;
}

function isLocalEndpoint(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

function friendlyNetworkError(error: unknown, baseUrl: string): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (/timeout|aborted/i.test(message) || (error instanceof Error && error.name === 'TimeoutError')) {
    return new Error('请求超时，请检查网络连接、代理设置或服务地址');
  }
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|socket hang up|certificate/i.test(message)) {
    return new Error(`无法连接服务（${baseUrl}）：${message}`);
  }
  return new Error(message);
}

interface HttpResult {
  ok: boolean;
  status: number;
  text: string;
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<HttpResult> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (error) {
    throw friendlyNetworkError(error, url);
  }
  const text = await response.text();
  return { ok: response.ok, status: response.status, text };
}

function extractErrorMessage(text: string, status: number): string {
  let detail = '';
  try {
    const data = JSON.parse(text) as Record<string, unknown>;
    const error = data.error as Record<string, unknown> | string | undefined;
    if (typeof error === 'string') detail = error;
    else if (error && typeof error.message === 'string') detail = error.message;
    else if (typeof data.message === 'string') detail = data.message;
    else if (typeof data.detail === 'string') detail = data.detail;
    else if (typeof data.msg === 'string') detail = data.msg;
  } catch {
    detail = text.trim();
  }
  detail = detail.replace(/\s+/g, ' ').slice(0, 300);
  return `HTTP ${status}${detail ? `：${detail}` : ''}`;
}

function authHeaders(apiKey: string): Record<string, string> {
  return apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
}

/* -------------------------------------------------------------------------- */
/* Chat completions                                                           */
/* -------------------------------------------------------------------------- */

export interface ChatOptions {
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

export async function chatCompletion(
  config: RuntimeAiConfig,
  messages: ChatMessage[],
  options: ChatOptions = {}
): Promise<{ content: string; model: string }> {
  if (!config.model.trim()) throw new Error('未填写模型名称');
  if (!config.apiKey && !isLocalEndpoint(config.baseUrl)) {
    throw new Error('未配置 API Key');
  }
  const url = apiEndpoint(config.baseUrl, '/chat/completions');
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...authHeaders(config.apiKey) };
  const body: Record<string, unknown> = {
    model: config.model.trim(),
    messages,
    stream: false,
    max_tokens: options.maxTokens ?? 4096
  };
  if (options.temperature !== undefined) body.temperature = options.temperature;
  if (options.json) body.response_format = { type: 'json_object' };

  let result = await postJson(url, headers, body, options.timeoutMs ?? 180_000);
  // Some OpenAI-compatible gateways reject response_format; retry once without it.
  if (!result.ok && options.json && result.status === 400 && /response_format|json_object/i.test(result.text)) {
    delete body.response_format;
    result = await postJson(url, headers, body, options.timeoutMs ?? 180_000);
  }
  if (!result.ok) throw new Error(`模型接口调用失败（${extractErrorMessage(result.text, result.status)}）`);

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(result.text) as Record<string, unknown>;
  } catch {
    throw new Error('模型接口返回了无法解析的内容');
  }
  const choices = data.choices as Array<Record<string, unknown>> | undefined;
  const first = choices?.[0];
  const message = first?.message as Record<string, unknown> | undefined;
  let content = '';
  if (typeof message?.content === 'string') {
    content = message.content;
  } else if (Array.isArray(message?.content)) {
    content = (message.content as Array<Record<string, unknown>>)
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .join('');
  }
  return { content: content.trim(), model: typeof data.model === 'string' ? data.model : config.model };
}

export function isLlmConfigured(config: RuntimeAiConfig): boolean {
  return Boolean(config.baseUrl.trim() && config.model.trim() && (config.apiKey || isLocalEndpoint(config.baseUrl)));
}

export function isAsrConfigured(config: RuntimeAsrConfig): boolean {
  if (config.preset === 'local') return true;
  return Boolean(config.baseUrl.trim() && config.model.trim() && (config.apiKey || isLocalEndpoint(config.baseUrl)));
}

export async function testLlm(config: RuntimeAiConfig): Promise<TestResult> {
  try {
    await chatCompletion(
      config,
      [{ role: 'user', content: '请只回复两个字母：OK' }],
      { maxTokens: 16, timeoutMs: 30_000, temperature: 0 }
    );
    return { ok: true, message: `连接成功，模型「${config.model}」可用` };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

export function extractJsonFromLlm(content: string): unknown {
  let text = content.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(text);
  if (fence) text = fence[1].trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
    throw new Error('AI 返回内容不是有效的 JSON');
  }
}

export async function generateMinutesWithLlm(config: RuntimeAiConfig, meeting: Meeting): Promise<Minutes> {
  const transcriptText = formatTranscriptForPrompt(meeting.transcript);
  if (!transcriptText.trim()) throw new Error('没有可用于生成纪要的转写内容');
  const messages = buildMinutesMessages(meeting.subject, truncateTranscript(transcriptText));
  const result = await chatCompletion(config, messages, { json: true, maxTokens: 4096, timeoutMs: 180_000 });
  const parsed = extractJsonFromLlm(result.content);
  return normalizeLlmMinutes(parsed, result.model || config.model);
}

/* -------------------------------------------------------------------------- */
/* Speech to text                                                             */
/* -------------------------------------------------------------------------- */

export async function transcribeAudio(
  config: RuntimeAsrConfig,
  audio: Buffer,
  mimeType: string,
  fileName: string,
  prompt?: string
): Promise<string> {
  if (config.preset === 'local') {
    return transcribeWithLocalWhisper(config, audio, fileName, prompt);
  }
  if (!config.model.trim()) throw new Error('未填写语音转写模型名称');
  if (!config.apiKey && !isLocalEndpoint(config.baseUrl)) throw new Error('未配置语音转写 API Key');
  const url = apiEndpoint(config.baseUrl, '/audio/transcriptions');
  const send = async (withPrompt: boolean): Promise<{ ok: boolean; status: number; text: string }> => {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(audio)], { type: mimeType || 'audio/webm' }), fileName);
    form.append('model', config.model.trim());
    if (config.language && config.language !== 'auto') form.append('language', config.language);
    if (withPrompt && prompt && prompt.trim()) form.append('prompt', prompt.trim());
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: authHeaders(config.apiKey),
        body: form,
        signal: AbortSignal.timeout(120_000)
      });
    } catch (error) {
      throw friendlyNetworkError(error, url);
    }
    return { ok: response.ok, status: response.status, text: await response.text() };
  };
  let result = await send(true);
  // Some gateways reject the continuity prompt; retry once without it.
  if (!result.ok && result.status === 400 && prompt && prompt.trim()) {
    result = await send(false);
  }
  const text = result.text;
  if (!result.ok) throw new Error(`语音转写失败（${extractErrorMessage(text, result.status)}）`);
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error('语音转写服务返回了无法解析的内容');
  }
  const transcript = data.text ?? data.transcript ?? data.result;
  return typeof transcript === 'string' ? transcript.trim() : '';
}

function makeSilenceWav(seconds = 1.5, sampleRate = 16_000): Buffer {
  const samples = Math.floor(seconds * sampleRate);
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

export async function testAsr(config: RuntimeAsrConfig): Promise<TestResult> {
  try {
    if (config.preset === 'local') {
      const result = await runLocalAsr(['--check', '--model', config.model || 'small'], 60_000);
      return { ok: true, message: result.message || `本机 faster-whisper 可用（模型 ${config.model || 'small'}）` };
    }
    if (!config.model.trim()) throw new Error('未填写语音转写模型名称');
    if (!config.apiKey && !isLocalEndpoint(config.baseUrl)) throw new Error('未配置语音转写 API Key');
    await transcribeAudio({ ...config, language: 'auto' }, makeSilenceWav(), 'audio/wav', 'temates-check.wav');
    return { ok: true, message: `转写服务连接成功，模型「${config.model}」可用` };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

/* -------------------------------------------------------------------------- */
/* Local faster-whisper bridge                                                */
/* -------------------------------------------------------------------------- */

function resolveLocalScript(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'python', 'asr_local.py')
    : path.join(app.getAppPath(), 'python', 'asr_local.py');
}

function localPythonCommand(): string {
  if (process.env.TEMATES_PYTHON) return process.env.TEMATES_PYTHON;
  return process.platform === 'win32' ? 'python' : 'python3';
}

interface LocalRunResult {
  stdout: string;
  stderr: string;
  message?: string;
  text?: string;
}

function runLocalAsr(args: string[], timeoutMs: number): Promise<LocalRunResult> {
  const script = resolveLocalScript();
  if (!fs.existsSync(script)) {
    return Promise.reject(new Error(`找不到本机转写脚本：${script}`));
  }
  const python = localPythonCommand();
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(python, [script, ...args], { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    } catch (error) {
      reject(new Error(`无法启动 Python（${python}）：${error instanceof Error ? error.message : String(error)}`));
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error('本机语音转写超时'));
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (data: string) => {
      stdout += data;
    });
    child.stderr.on('data', (data: string) => {
      stderr += data;
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error.code === 'ENOENT') {
        reject(new Error(`找不到 Python 解释器「${python}」。请安装 Python，或设置环境变量 TEMATES_PYTHON 指向可用的 python.exe`));
      } else {
        reject(new Error(`启动本机转写失败：${error.message}`));
      }
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const lines = stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      let payload: Record<string, unknown> | null = null;
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        try {
          const parsed = JSON.parse(lines[i]) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object') {
            payload = parsed;
            break;
          }
        } catch {
          /* not JSON; keep looking upward */
        }
      }
      if (code !== 0 || !payload || payload.ok === false) {
        const detail = String(payload?.error || stderr || stdout || '').trim();
        if (/No module named ['"]?faster_whisper/i.test(detail)) {
          reject(
            new Error(
              `本机转写依赖未安装。请在 Python 环境中执行：pip install faster-whisper（当前解释器：${python}），或设置 TEMATES_PYTHON 指向已安装的 python.exe`
            )
          );
        } else if (/No module named/i.test(detail)) {
          reject(new Error(`本机转写脚本缺少依赖：${detail.slice(0, 200)}`));
        } else {
          reject(new Error(`本机转写失败：${detail.slice(0, 300) || `退出码 ${code}`}`));
        }
        return;
      }
      resolve({
        stdout,
        stderr,
        message: typeof payload.message === 'string' ? payload.message : undefined,
        text: typeof payload.text === 'string' ? payload.text : undefined
      });
    });
  });
}

async function transcribeWithLocalWhisper(config: RuntimeAsrConfig, audio: Buffer, fileName: string, prompt?: string): Promise<string> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'temates-asr-'));
  const extension = path.extname(fileName) || (fileName.endsWith('.wav') ? '.wav' : '.webm');
  const audioPath = path.join(tempDir, `audio${extension}`);
  try {
    fs.writeFileSync(audioPath, audio);
    const args = ['--audio', audioPath, '--model', config.model || 'small', '--language', config.language || 'auto'];
    if (prompt && prompt.trim()) args.push('--prompt', prompt.trim());
    const result = await runLocalAsr(args, 10 * 60_000);
    return (result.text ?? '').trim();
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      /* ignore cleanup failure */
    }
  }
}
