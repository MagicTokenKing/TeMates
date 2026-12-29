import type { AsrPreset, LlmPreset } from './types';

export interface LlmPresetDef {
  id: LlmPreset;
  label: string;
  baseUrl: string;
  model: string;
  hint: string;
  needsKey: boolean;
}

export interface AsrPresetDef {
  id: AsrPreset;
  label: string;
  baseUrl: string;
  model: string;
  hint: string;
  needsKey: boolean;
}

export const LLM_PRESETS: LlmPresetDef[] = [
  {
    id: 'gateway',
    label: '本机模型服务',
    baseUrl: '',
    model: '',
    hint: '从本机配置导入可用模型。',
    needsKey: false
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    hint: '中文纪要效果稳定，价格低。在 platform.deepseek.com 创建 API Key。',
    needsKey: true
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    hint: '使用 OpenAI 官方 API 或兼容网关。',
    needsKey: true
  },
  {
    id: 'qwen',
    label: '通义千问（DashScope）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    hint: '阿里云百炼兼容模式，适合国内网络环境。',
    needsKey: true
  },
  {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-72B-Instruct',
    hint: 'OpenAI 兼容接口，可按控制台可用模型修改模型名。',
    needsKey: true
  },
  {
    id: 'ollama',
    label: 'Ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5:7b',
    hint: '数据不出本机，无需 API Key；请先启动 Ollama 并拉取对应模型。',
    needsKey: false
  },
  {
    id: 'custom',
    label: '自定义兼容接口',
    baseUrl: '',
    model: '',
    hint: '任意兼容 /chat/completions 的服务，填写 Base URL（通常以 /v1 结尾）。',
    needsKey: true
  }
];

export const ASR_PRESETS: AsrPresetDef[] = [
  {
    id: 'gateway',
    label: '本机模型服务',
    baseUrl: '',
    model: '',
    hint: '从本机配置导入可用语音模型。',
    needsKey: false
  },
  {
    id: 'openai',
    label: 'OpenAI 语音转写',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini-transcribe',
    hint: '支持 webm/opus 分片直传，中文识别准确，适合实时分片转写。',
    needsKey: true
  },
  {
    id: 'groq',
    label: 'Groq Whisper',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'whisper-large-v3-turbo',
    hint: '速度快、价格低；兼容 /audio/transcriptions，支持 webm。',
    needsKey: true
  },
  {
    id: 'siliconflow',
    label: '硅基流动 SenseVoice',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'FunAudioLLM/SenseVoiceSmall',
    hint: '中文识别快；若服务端不接受 webm 分片，请改用 OpenAI / Groq 或本机模式。',
    needsKey: true
  },
  {
    id: 'local',
    label: '本机 faster-whisper',
    baseUrl: '',
    model: 'small',
    hint: '离线运行，需本机 Python 安装 faster-whisper（pip install faster-whisper）。首次使用会下载模型。',
    needsKey: false
  },
  {
    id: 'custom',
    label: '自定义兼容接口',
    baseUrl: '',
    model: '',
    hint: '任意兼容 /audio/transcriptions 的服务，填写 Base URL（通常以 /v1 结尾）。',
    needsKey: true
  }
];

export const DEFAULT_LLM_PRESET: LlmPreset = 'deepseek';
export const DEFAULT_ASR_PRESET: AsrPreset = 'openai';

export const MS_REDIRECT_URI = 'http://localhost:53682/callback';

export function getLlmPreset(id: string): LlmPresetDef {
  return LLM_PRESETS.find((p) => p.id === id) ?? LLM_PRESETS[LLM_PRESETS.length - 1];
}

export function getAsrPreset(id: string): AsrPresetDef {
  return ASR_PRESETS.find((p) => p.id === id) ?? ASR_PRESETS[ASR_PRESETS.length - 1];
}
