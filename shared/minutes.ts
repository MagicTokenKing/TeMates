import type { ActionItem, Decision, Meeting, Minutes, TranscriptSegment } from './types';
import { formatDuration, formatFullDate, formatTimestamp } from './format';

export const SOURCE_LABELS: Record<TranscriptSegment['source'], string> = {
  remote: '远端参会人',
  local: '我（本机）',
  mixed: '发言人'
};

export function speakerLabel(segment: TranscriptSegment): string {
  return segment.speaker?.trim() || SOURCE_LABELS[segment.source] || '发言人';
}

/* -------------------------------------------------------------------------- */
/* Transcript import & formatting                                             */
/* -------------------------------------------------------------------------- */

const TIMESTAMP_LINE_RE = /^\[?(\d{1,2}):(\d{2})(?::(\d{2}))?\]?\s*(?:[-–—|]\s*)?(.*)$/;

function splitSpeaker(text: string): { speaker?: string; content: string } {
  const match = /^([^：:]{1,24})[：:]\s*(.+)$/.exec(text);
  if (!match) return { content: text };
  const candidate = match[1].trim();
  const looksLikeSpeaker =
    candidate.length > 0 &&
    !/[。！？!?，,；;]/.test(candidate) &&
    !/^\d+$/.test(candidate) &&
    !/^https?$/i.test(candidate) &&
    !candidate.includes('://') &&
    candidate.split(/\s+/).length <= 4;
  if (!looksLikeSpeaker) return { content: text };
  return { speaker: candidate, content: match[2].trim() };
}

/**
 * Parses pasted transcript text. Supported line shapes:
 *   [00:12] 张三：内容...      / 00:12 张三: content...
 *   [01:02:03] Speaker 1: ...  / plain text lines
 */
export function parseTranscriptText(input: string): TranscriptSegment[] {
  const lines = input.replace(/^\uFEFF/, '').split(/\r?\n/);
  const segments: TranscriptSegment[] = [];
  let pendingStart: number | null = null;
  let counter = 0;

  const nextId = () => `imp-${++counter}`;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    let startMs: number | null = null;
    let rest = line;
    const ts = TIMESTAMP_LINE_RE.exec(line);
    // Avoid treating a bare clock value such as "10:30" as an empty timestamp line.
    if (ts) {
      const a = Number(ts[1]);
      const b = Number(ts[2]);
      const c = ts[3] !== undefined ? Number(ts[3]) : null;
      if (b < 60 && (c === null || c < 60)) {
        startMs = c === null ? (a * 60 + b) * 1000 : ((a * 60 + b) * 60 + c) * 1000;
        rest = ts[4].trim();
      }
    }

    if (startMs !== null) {
      pendingStart = startMs;
      if (!rest) continue;
    }

    const { speaker, content } = splitSpeaker(rest);
    if (!content) continue;

    const previous = segments[segments.length - 1];
    if (startMs === null && segments.length > 0 && !speaker) {
      previous.text = `${previous.text} ${content}`.trim();
      continue;
    }

    segments.push({
      id: nextId(),
      startMs: startMs ?? pendingStart ?? previous?.startMs ?? 0,
      endMs: 0,
      source: 'mixed',
      ...(speaker ? { speaker } : {}),
      text: content
    });
    pendingStart = null;
  }

  for (let i = 0; i < segments.length; i += 1) {
    segments[i].endMs = i < segments.length - 1 ? segments[i + 1].startMs : segments[i].startMs;
  }
  return segments;
}

/**
 * Short live chunks are transcribed with the previous text as a continuity
 * prompt. Some models echo that prompt; drop the duplicated prefix so the
 * transcript does not repeat itself.
 */
export function stripEchoedPrefix(previous: string, next: string): string {
  const nextText = next.trim();
  if (!nextText) return '';
  const prev = previous.trim();
  if (!prev) return nextText;
  if (nextText === prev) return '';
  const max = Math.min(prev.length, nextText.length, 40);
  for (let length = max; length >= 4; length -= 1) {
    const tail = prev.slice(prev.length - length);
    if (nextText.startsWith(tail)) return nextText.slice(length).replace(/^[\s，,。.、；;：:！!？?]+/, '').trim();
  }
  return nextText;
}

export function transcriptDurationMs(transcript: TranscriptSegment[]): number {
  return transcript.reduce((max, seg) => Math.max(max, seg.endMs, seg.startMs), 0);
}

export function formatTranscriptForPrompt(transcript: TranscriptSegment[]): string {
  const forceHours = transcriptDurationMs(transcript) >= 3_600_000;
  return transcript
    .map((segment) => `[${formatTimestamp(segment.startMs, forceHours)}] ${speakerLabel(segment)}：${segment.text.trim()}`)
    .join('\n');
}

export function truncateTranscript(text: string, limit = 48_000): string {
  if (text.length <= limit) return text;
  const headLength = Math.floor(limit * 0.65);
  const tailLength = Math.floor(limit * 0.3);
  return `${text.slice(0, headLength)}\n\n【……转写内容较长，中间部分已省略……】\n\n${text.slice(-tailLength)}`;
}

/* -------------------------------------------------------------------------- */
/* Local (extractive) minutes                                                 */
/* -------------------------------------------------------------------------- */

const FOCUS_CUES = [
  '决定',
  '确定',
  '结论',
  '方案',
  '计划',
  '目标',
  '重点',
  '核心',
  '需要',
  '推进',
  '负责',
  '节点',
  '截止',
  '预算',
  '交付',
  '上线',
  '风险',
  '阻塞',
  '问题',
  '同意',
  '确认',
  '建议',
  '优化',
  '客户',
  '需求',
  '质量',
  '进度',
  '测试',
  '发布',
  '资源',
  '支持',
  '复盘',
  '下一步'
];

const DECISION_RE =
  /(决定|确定|拍板|敲定|达成一致|一致同意|原则上同意|最终采用|选定|定下来|通过了|结论是|resolved to|decided to|agreed to)/i;
const ACTION_RE =
  /(负责|牵头|跟进|推进|落实|完成|提交|输出|整理|对接|安排|同步给|同步一下|补充|修改|修复|评审|提供|发送|联系|协调|准备|deadline|todo|action item|follow[ -]?up|will (?:send|share|prepare|follow|fix|update|review|check|confirm|own|handle|collect|draft))/i;
const RISK_RE = /(风险|阻塞|卡点|延期|来不及|担心|隐患|故障|不确定|依赖|缺人|资源不足|可能失败|blocker|risk|concern|at risk)/i;
const HIGHLIGHT_RE = /(核心|关键|本质|原则|最重要的是|一定要|必须|底线|关键是|一句话)/;
const DUE_RE =
  /((?:本周|这周|下周|下下周)[一二三四五六日天]|(?:本|下)?月(?:底|初)|今天内?|明天|后天|大后天|\d{1,2}月\d{1,2}[日号](?:前|之前|截止)?|\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:前|之前)?|(?:by|before)\s+(?:EOD\s+)?(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|(?:by|before)\s+EOD)/i;

const INVALID_OWNERS = new Set([
  '有人',
  '谁',
  '大家',
  '我们',
  '团队',
  '专人',
  '相关',
  '同事',
  '对方',
  '这边',
  '那边',
  '需要',
  '请',
  '由',
  '要',
  '安排',
  '这个',
  '那个',
  '产品',
  '项目',
  '开发',
  '测试',
  '运营'
]);

interface Sentence {
  text: string;
  speaker: string;
  startMs: number;
  index: number;
  source: TranscriptSegment['source'];
}

function splitIntoParts(text: string): string[] {
  const parts = text
    .split(/(?<=[。！？!?；;])\s*|\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const result: string[] = [];
  for (const part of parts) {
    if (part.length <= 120) {
      result.push(part);
      continue;
    }
    const clauses = part.split(/(?<=[，,、])/);
    let buffer = '';
    for (const clause of clauses) {
      if (buffer && (buffer + clause).length > 100) {
        result.push(buffer.trim());
        buffer = clause;
      } else {
        buffer += clause;
      }
    }
    if (buffer.trim()) result.push(buffer.trim());
  }
  return result;
}

function buildSentences(transcript: TranscriptSegment[]): Sentence[] {
  const sentences: Sentence[] = [];
  let index = 0;
  for (const segment of transcript) {
    const speaker = speakerLabel(segment);
    for (const part of splitIntoParts(segment.text)) {
      if (part.length < 2) continue;
      sentences.push({
        text: part,
        speaker,
        startMs: segment.startMs,
        index: index++,
        source: segment.source
      });
    }
  }
  return sentences;
}

function normalizeKey(text: string): string {
  return text.replace(/[\s，。,.!?！？；;：:、"'“”‘’]/g, '').toLowerCase();
}

function cleanTask(text: string): string {
  return text
    .replace(/^(?:嗯|呃|好的|好|那|然后|所以|另外|对|OK|ok)[，,、\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

function isQuestion(text: string): boolean {
  return /[？?]\s*$/.test(text);
}

function isValidOwner(raw: string): string {
  const candidate = raw.trim().replace(/^(?:由|请|让)\s*/, '');
  if (!candidate || candidate.length > 8) return '';
  if (INVALID_OWNERS.has(candidate)) return '';
  if (/^(需要|请|让|由|要|安排|专人|有人|谁|大家|团队)/.test(candidate)) return '';
  return candidate;
}

function extractOwner(text: string, speaker: string): string {
  const first = /由\s*([\u4e00-\u9fa5A-Za-z·]{1,8}?)\s*(?:负责|牵头|跟进|来)/.exec(text);
  if (first) {
    const owner = isValidOwner(first[1]);
    if (owner) return owner === '我' ? speaker : owner;
  }
  const second = /(?:请|让)\s*([\u4e00-\u9fa5A-Za-z·]{1,6}?)\s*(?:负责|牵头|跟进|来)/.exec(text);
  if (second) {
    const owner = isValidOwner(second[1]);
    if (owner) return owner === '我' ? speaker : owner;
  }
  if (/(?:我|我们)(?:来)?(?:负责|牵头|跟进|推进|落实|对接|整理|完成|输出)/.test(text)) {
    return speaker;
  }
  const third = /(?:^|[，,。；;：:\s])([\u4e00-\u9fa5A-Za-z·]{1,6}?)\s*(?:负责|牵头)(?:跟进|推进|落实|对接|整理|完成|输出|确认|处理|这件事)?/.exec(
    text
  );
  if (third) {
    const owner = isValidOwner(third[1]);
    if (owner) return owner === '我' ? speaker : owner;
  }
  const english = /\b([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\s+will\s+(?:send|share|prepare|follow|fix|update|review|check|confirm|own|handle|collect|draft|schedule|test|deliver)\b/.exec(
    text
  );
  if (english) return english[1];
  return '待定';
}

function extractDueDate(text: string): string {
  const match = DUE_RE.exec(text);
  return match ? match[1] : '待定';
}

function extractPriority(text: string): ActionItem['priority'] {
  if (/(紧急|尽快|马上|立即|今天内?|asap|urgent|阻塞|最高优先级|高优先级)/i.test(text)) return 'high';
  if (/(有空|不急|可选|低优先级|nice to have)/i.test(text)) return 'low';
  return 'medium';
}

function pickKeyPoints(sentences: Sentence[]): string[] {
  if (sentences.length === 0) return [];
  const scored = sentences
    .filter((sentence) => sentence.text.length >= 8)
    .map((sentence) => {
      let hits = 0;
      for (const cue of FOCUS_CUES) {
        if (sentence.text.includes(cue)) hits += 1;
      }
      let score = Math.min(hits, 6) * 2;
      if (sentence.index === 0) score += 2;
      else if (sentence.index === 1) score += 1;
      if (/\d/.test(sentence.text)) score += 1;
      if (sentence.text.length >= 18 && sentence.text.length <= 90) score += 1;
      return { sentence, score };
    });
  const pool = scored.length > 0 ? scored : sentences.map((sentence) => ({ sentence, score: 1 }));
  const sorted = [...pool].sort((a, b) => b.score - a.score || a.sentence.index - b.sentence.index);
  const chosen: Sentence[] = [];
  const seen = new Set<string>();
  const target = Math.min(6, pool.length);
  for (const { sentence } of sorted) {
    if (chosen.length >= target) break;
    const key = normalizeKey(sentence.text);
    if (seen.has(key)) continue;
    seen.add(key);
    chosen.push(sentence);
  }
  const desiredMinimum = Math.min(3, pool.length);
  for (const sentence of sentences) {
    if (chosen.length >= desiredMinimum) break;
    if (chosen.includes(sentence)) continue;
    const key = normalizeKey(sentence.text);
    if (seen.has(key)) continue;
    seen.add(key);
    chosen.push(sentence);
  }
  return chosen.sort((a, b) => a.index - b.index).map((sentence) => sentence.text);
}

/**
 * Deterministic, rule-based minutes used when no LLM is configured or the LLM
 * call fails. It only selects verbatim transcript sentences and marks unknown
 * owners/dates as "待定", so it never invents facts.
 */
export function extractiveMinutes(transcript: TranscriptSegment[]): Minutes {
  const sentences = buildSentences(transcript);
  const durationSec = Math.round(transcriptDurationMs(transcript) / 1000);
  const empty: Minutes = {
    generatedAt: new Date().toISOString(),
    mode: 'extractive',
    overview: '',
    keyPoints: [],
    decisions: [],
    actionItems: [],
    risks: [],
    highlights: []
  };
  if (sentences.length === 0) {
    return { ...empty, overview: '暂无转写内容，无法生成纪要。' };
  }

  const speakers = new Set(sentences.map((sentence) => sentence.speaker));
  const lead = sentences
    .slice(0, 2)
    .map((sentence) => sentence.text)
    .join(' ');
  const durationText = durationSec > 0 ? `约 ${Math.max(1, Math.round(durationSec / 60))} 分钟` : '时长未标注';
  const overview = (
    `本记录包含 ${transcript.length} 段转写，${durationText}，涉及 ${speakers.size} 个发言来源。` +
    (lead ? `开场内容：${lead}` : '')
  ).slice(0, 260);

  const takeUnique = <T,>(items: T[], keyOf: (item: T) => string, max: number): T[] => {
    // Each category dedupes independently: the same sentence may legitimately
    // be both a decision and an action item.
    const seen = new Set<string>();
    const result: T[] = [];
    for (const item of items) {
      const key = keyOf(item);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(item);
      if (result.length >= max) break;
    }
    return result;
  };

  const decisions: Decision[] = takeUnique(
    sentences
      .filter((sentence) => !isQuestion(sentence.text) && DECISION_RE.test(sentence.text) && sentence.text.length >= 6)
      .map((sentence) => {
        const owner = extractOwner(sentence.text, sentence.speaker);
        return { content: cleanTask(sentence.text), ...(owner !== '待定' ? { owner } : {}) };
      }),
    (decision) => normalizeKey(decision.content),
    6
  );

  const actionItems: ActionItem[] = takeUnique(
    sentences
      .filter((sentence) => !isQuestion(sentence.text) && ACTION_RE.test(sentence.text) && sentence.text.length >= 8)
      .map((sentence) => ({
        task: cleanTask(sentence.text),
        owner: extractOwner(sentence.text, sentence.speaker),
        dueDate: extractDueDate(sentence.text),
        priority: extractPriority(sentence.text)
      })),
    (item) => normalizeKey(item.task),
    8
  );

  const risks = takeUnique(
    sentences
      .filter((sentence) => RISK_RE.test(sentence.text) && !isQuestion(sentence.text) && sentence.text.length >= 8)
      .map((sentence) => cleanTask(sentence.text)),
    normalizeKey,
    5
  );

  const highlights = sentences
    .filter((sentence) => HIGHLIGHT_RE.test(sentence.text) && sentence.text.length >= 12 && sentence.text.length <= 120)
    .sort((a, b) => a.index - b.index)
    .slice(0, 3)
    .map((sentence) => cleanTask(sentence.text));

  return {
    ...empty,
    overview,
    keyPoints: pickKeyPoints(sentences),
    decisions,
    actionItems,
    risks,
    highlights
  };
}

/* -------------------------------------------------------------------------- */
/* LLM prompt & normalization                                                 */
/* -------------------------------------------------------------------------- */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export function buildMinutesMessages(subject: string, transcriptText: string): ChatMessage[] {
  const system = [
    '你是一名严谨的资深会议秘书，负责把会议转写整理成可执行的中文会议纪要。',
    '必须遵守：',
    '1. 只依据转写内容整理，不得编造转写中没有出现的观点、数字、决议、人名或截止时间。',
    '2. 信息不明确时写“待定”，不确定的内容不要强行下结论；转写中的口语、识别错误可做保守润色，但不得改变原意。',
    '3. “highlights”必须是转写中发言的原句摘录（可删去口头语），不得改写或杜撰。',
    '4. 转写中标为“远端参会人”或“我（本机）”时，若无法确定具体姓名，owner 写“待定”或沿用该称呼，不要猜测真实姓名。',
    '5. 输出必须是严格合法的 JSON 对象，不要输出 Markdown 代码块、注释或任何额外文字。',
    '6. 除非转写几乎全是英文，否则所有内容使用简体中文；专有名词、产品名和英文术语可保留原文。'
  ].join('\n');

  const user = [
    `会议主题：${subject}`,
    '',
    '请输出如下结构的 JSON：',
    '{',
    '  "overview": "3-5 句话的会议概述，说明背景、讨论重点与结论",',
    '  "keyPoints": ["核心要点，每条一句话，4-8 条"],',
    '  "decisions": [{"content": "已明确的决议", "owner": "负责人，没有则写待定"}],',
    '  "actionItems": [{"task": "具体可执行的任务", "owner": "负责人或待定", "dueDate": "截止时间或待定", "priority": "high | medium | low"}],',
    '  "risks": ["风险、阻塞或待解决问题，没有则为空数组"],',
    '  "highlights": ["转写中的关键原句摘录，0-4 条"]',
    '}',
    '',
    '会议转写如下：',
    '"""',
    transcriptText,
    '"""'
  ].join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function toText(value: unknown): string {
  if (typeof value === 'string') return value.replace(/\s+/g, ' ').trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function pickText(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const text = toText(record[key]);
    if (text) return text;
  }
  return '';
}

function toTextArray(value: unknown, max: number): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' && value.trim() ? [value] : [];
  const result: string[] = [];
  for (const item of list) {
    const text = typeof item === 'string' || typeof item === 'number' ? toText(item) : pickText(asRecord(item), ['text', 'content', 'point', 'quote', 'item', 'value']);
    const cleaned = text.replace(/^[-*•\d.、)\s]+/, '').trim();
    if (cleaned) result.push(cleaned);
    if (result.length >= max) break;
  }
  return result;
}

function normalizePriority(value: unknown): ActionItem['priority'] {
  const text = toText(value).toLowerCase();
  if (/(high|高|紧急|urgent|p0|p1|1)/.test(text) && !/(低|low)/.test(text)) return 'high';
  if (/(low|低|不急|p3|p4)/.test(text)) return 'low';
  return 'medium';
}

/** Normalizes and validates LLM JSON output into a Minutes object. */
export function normalizeLlmMinutes(raw: unknown, model?: string): Minutes {
  const data = asRecord(raw);
  const overview = pickText(data, ['overview', 'summary', 'abstract', 'overviewText']);
  const keyPoints = toTextArray(data.keyPoints ?? data.key_points ?? data.points, 10);
  const decisions: Decision[] = [];
  const rawDecisions = Array.isArray(data.decisions) ? data.decisions : [];
  for (const item of rawDecisions) {
    if (typeof item === 'string') {
      const content = toText(item);
      if (content) decisions.push({ content });
    } else {
      const record = asRecord(item);
      const content = pickText(record, ['content', 'decision', 'text', 'item', 'description']);
      if (!content) continue;
      const owner = pickText(record, ['owner', 'assignee', 'person', 'responsible']);
      decisions.push({ content, ...(owner && owner !== '待定' ? { owner } : {}) });
    }
    if (decisions.length >= 10) break;
  }
  const actionItems: ActionItem[] = [];
  const rawActions = Array.isArray(data.actionItems ?? data.action_items ?? data.todos) ? ((data.actionItems ?? data.action_items ?? data.todos) as unknown[]) : [];
  for (const item of rawActions) {
    if (typeof item === 'string') {
      const task = toText(item);
      if (task) actionItems.push({ task, owner: '待定', dueDate: '待定', priority: 'medium' });
    } else {
      const record = asRecord(item);
      const task = pickText(record, ['task', 'action', 'item', 'content', 'title', 'description']);
      if (!task) continue;
      actionItems.push({
        task,
        owner: pickText(record, ['owner', 'assignee', 'person', 'responsible']) || '待定',
        dueDate: pickText(record, ['dueDate', 'due_date', 'due', 'deadline', 'date']) || '待定',
        priority: normalizePriority(record.priority ?? record.level)
      });
    }
    if (actionItems.length >= 15) break;
  }
  const risks = toTextArray(data.risks ?? data.risk ?? data.concerns, 8);
  const highlights = toTextArray(data.highlights ?? data.quotes ?? data.highlight, 6);

  if (!overview && keyPoints.length === 0 && decisions.length === 0 && actionItems.length === 0 && risks.length === 0) {
    throw new Error('AI 返回的纪要内容为空');
  }

  return {
    generatedAt: new Date().toISOString(),
    mode: 'llm',
    ...(model ? { model } : {}),
    overview,
    keyPoints,
    decisions,
    actionItems,
    risks,
    highlights
  };
}

/* -------------------------------------------------------------------------- */
/* Markdown export                                                            */
/* -------------------------------------------------------------------------- */

const PRIORITY_LABELS: Record<ActionItem['priority'], string> = {
  high: '高',
  medium: '中',
  low: '低'
};

function escapeTableCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

export function buildMarkdown(meeting: Meeting): string {
  const lines: string[] = [];
  const minutes = meeting.minutes;
  const modeLabel = minutes
    ? minutes.mode === 'llm'
      ? `AI 生成（${minutes.model || '大模型'}）`
      : '基础提取模式（未经大模型润色，建议人工复核）'
    : '未生成';

  lines.push(`# ${meeting.subject}`, '');
  lines.push(`> 会议时间：${formatFullDate(meeting.startTime)}  `);
  lines.push(`> 会议时长：${formatDuration(meeting.durationSec)}  `);
  lines.push(`> 参会人：${meeting.attendees.length > 0 ? meeting.attendees.join('、') : '未记录'}  `);
  lines.push(`> 纪要方式：${modeLabel}`, '');

  if (!minutes) {
    lines.push('## 会议概览', '', '本次会议尚未生成纪要。', '');
  } else {
    lines.push('## 会议概览', '', minutes.overview || '暂无概述。', '');

    lines.push('## 核心要点', '');
    if (minutes.keyPoints.length > 0) {
      minutes.keyPoints.forEach((point, index) => lines.push(`${index + 1}. ${point}`));
    } else {
      lines.push('本次会议未提取到明确的核心要点。');
    }
    lines.push('');

    lines.push('## 决议事项', '');
    if (minutes.decisions.length > 0) {
      for (const decision of minutes.decisions) {
        lines.push(`- ${decision.content}${decision.owner ? `（负责人：${decision.owner}）` : ''}`);
      }
    } else {
      lines.push('本次会议未识别到明确的决议事项。');
    }
    lines.push('');

    lines.push('## 待办事项', '');
    if (minutes.actionItems.length > 0) {
      lines.push('| 序号 | 事项 | 负责人 | 截止时间 | 优先级 |', '| --- | --- | --- | --- | --- |');
      minutes.actionItems.forEach((item, index) => {
        lines.push(
          `| ${index + 1} | ${escapeTableCell(item.task)} | ${escapeTableCell(item.owner || '待定')} | ${escapeTableCell(item.dueDate || '待定')} | ${PRIORITY_LABELS[item.priority] ?? '中'} |`
        );
      });
    } else {
      lines.push('本次会议未识别到明确的待办事项。');
    }
    lines.push('');

    lines.push('## 风险与关注', '');
    if (minutes.risks.length > 0) {
      minutes.risks.forEach((risk) => lines.push(`- ${risk}`));
    } else {
      lines.push('本次会议未识别到明确的风险或阻塞项。');
    }
    lines.push('');

    lines.push('## 会议亮点', '');
    if (minutes.highlights.length > 0) {
      minutes.highlights.forEach((quote) => lines.push(`> ${quote}`, ''));
    } else {
      lines.push('本次会议未摘录到亮点原句。', '');
    }
  }

  if (meeting.transcript.length > 0) {
    lines.push('## 全文转写', '');
    const forceHours = transcriptDurationMs(meeting.transcript) >= 3_600_000;
    for (const segment of meeting.transcript) {
      lines.push(`**${formatTimestamp(segment.startMs, forceHours)} · ${speakerLabel(segment)}**`, '', segment.text.trim(), '');
    }
  }

  lines.push('---', '', '由 TeMates 生成 · https://github.com/MagicTokenKing/TeMates', '');
  return lines.join('\n');
}
