import { describe, expect, it } from 'vitest';
import type { Meeting, TranscriptSegment } from '../shared/types';
import {
  buildMarkdown,
  buildMinutesMessages,
  extractiveMinutes,
  formatTranscriptForPrompt,
  normalizeLlmMinutes,
  parseTranscriptText,
  stripEchoedPrefix,
  truncateTranscript
} from '../shared/minutes';

function segment(partial: Partial<TranscriptSegment> & { text: string; startMs: number }): TranscriptSegment {
  return {
    id: Math.random().toString(36).slice(2),
    endMs: partial.startMs + 10_000,
    source: 'remote',
    speaker: '远端参会人',
    ...partial
  };
}

describe('parseTranscriptText', () => {
  it('parses timestamps, speakers, continuation lines and bare timestamps', () => {
    const result = parseTranscriptText(`[00:05] 张三：第一句。
延续内容。
[00:20] 李四: 第二句。
[01:00]
王五：第三句。`);
    expect(result).toHaveLength(3);
    expect(result[0]).toMatchObject({ startMs: 5000, endMs: 20000, speaker: '张三', text: '第一句。 延续内容。' });
    expect(result[1]).toMatchObject({ startMs: 20000, endMs: 60000, speaker: '李四', text: '第二句。' });
    expect(result[2]).toMatchObject({ startMs: 60000, speaker: '王五', text: '第三句。' });
  });

  it('supports h:mm:ss timestamps and merges plain text lines', () => {
    const withHours = parseTranscriptText('[01:02:03] Speaker 1: Hello world');
    expect(withHours[0]).toMatchObject({ startMs: 3_723_000, speaker: 'Speaker 1', text: 'Hello world' });

    const plain = parseTranscriptText('今天主要讨论上线计划。\n下周一提交测试报告。');
    expect(plain).toHaveLength(1);
    expect(plain[0].text).toBe('今天主要讨论上线计划。 下周一提交测试报告。');
    expect(plain[0].speaker).toBeUndefined();
    expect(plain[0].source).toBe('mixed');
  });

  it('returns an empty list for blank input', () => {
    expect(parseTranscriptText('   \n  ')).toEqual([]);
  });
});

describe('extractiveMinutes', () => {
  const transcript: TranscriptSegment[] = [
    segment({ startMs: 0, endMs: 20_000, text: '今天主要讨论上线计划。张三负责在本周五前完成接口联调。' }),
    segment({ startMs: 20_000, endMs: 35_000, source: 'local', speaker: '我（本机）', text: '我来负责整理测试报告。' }),
    segment({ startMs: 35_000, endMs: 50_000, text: '我们决定采用方案 A。' }),
    segment({ startMs: 50_000, endMs: 65_000, text: '风险是测试时间比较紧，可能延期。' }),
    segment({ startMs: 65_000, endMs: 80_000, text: '这个模块由李四负责，下周一前提交评审材料。' }),
    segment({ startMs: 80_000, endMs: 90_000, text: '大家还有什么问题吗？' })
  ];

  it('extracts actions with owners, due dates and priorities from explicit cues only', () => {
    const minutes = extractiveMinutes(transcript);
    expect(minutes.mode).toBe('extractive');
    expect(minutes.overview).toContain('6 段转写');
    expect(minutes.keyPoints.length).toBeGreaterThanOrEqual(3);
    expect(minutes.actionItems.length).toBeGreaterThanOrEqual(3);

    const first = minutes.actionItems.find((item) => item.task.includes('接口联调'));
    expect(first).toMatchObject({ owner: '张三', dueDate: '本周五', priority: 'medium' });

    const self = minutes.actionItems.find((item) => item.task.includes('测试报告'));
    expect(self).toMatchObject({ owner: '我（本机）', dueDate: '待定' });

    const third = minutes.actionItems.find((item) => item.task.includes('评审材料'));
    expect(third).toMatchObject({ owner: '李四', dueDate: '下周一' });

    // A question must never become an action item or decision.
    expect(minutes.actionItems.some((item) => item.task.includes('有什么问题'))).toBe(false);
  });

  it('extracts decisions and risks without inventing content', () => {
    const minutes = extractiveMinutes(transcript);
    expect(minutes.decisions.some((decision) => decision.content.includes('采用方案 A'))).toBe(true);
    expect(minutes.risks.some((risk) => risk.includes('测试时间比较紧'))).toBe(true);
    // Every extracted string must originate from the transcript.
    const allText = transcript.map((item) => item.text).join('\n');
    for (const point of [...minutes.keyPoints, ...minutes.risks, ...minutes.highlights]) {
      expect(allText).toContain(point.replace(/。$/, ''));
    }
    for (const item of minutes.actionItems) {
      expect(allText).toContain(item.task.replace(/。$/, ''));
    }
  });

  it('handles empty transcripts without fabricating minutes', () => {
    const minutes = extractiveMinutes([]);
    expect(minutes.keyPoints).toEqual([]);
    expect(minutes.actionItems).toEqual([]);
    expect(minutes.decisions).toEqual([]);
    expect(minutes.overview).toContain('暂无转写内容');
  });
});

describe('normalizeLlmMinutes', () => {
  it('normalizes loosely shaped model output', () => {
    const minutes = normalizeLlmMinutes(
      {
        overview: '  会议确认了上线计划。 ',
        keyPoints: [{ text: '要点一' }, '要点二'],
        decisions: ['采用方案 A', { content: '周五上线', owner: '张三' }],
        actionItems: [
          { action: '完成联调', assignee: '张三', deadline: '本周五', priority: '高' },
          '整理测试报告',
          { task: '', owner: '李四' }
        ],
        risks: '测试时间紧张',
        highlights: [{ quote: '原句摘录' }]
      },
      'deepseek-chat'
    );
    expect(minutes.mode).toBe('llm');
    expect(minutes.model).toBe('deepseek-chat');
    expect(minutes.overview).toBe('会议确认了上线计划。');
    expect(minutes.keyPoints).toEqual(['要点一', '要点二']);
    expect(minutes.decisions).toEqual([{ content: '采用方案 A' }, { content: '周五上线', owner: '张三' }]);
    expect(minutes.actionItems).toEqual([
      { task: '完成联调', owner: '张三', dueDate: '本周五', priority: 'high' },
      { task: '整理测试报告', owner: '待定', dueDate: '待定', priority: 'medium' }
    ]);
    expect(minutes.risks).toEqual(['测试时间紧张']);
    expect(minutes.highlights).toEqual(['原句摘录']);
  });

  it('throws when the model returns no usable minutes', () => {
    expect(() => normalizeLlmMinutes({})).toThrow(/为空/);
    expect(() => normalizeLlmMinutes(null)).toThrow(/为空/);
  });
});

describe('prompt and formatting helpers', () => {
  it('builds a transcript with timestamps and speaker labels', () => {
    const text = formatTranscriptForPrompt([
      segment({ startMs: 0, text: '大家好' }),
      segment({ startMs: 65_000, source: 'local', speaker: '陈工', text: '开始吧' }),
      segment({ startMs: 3_600_000, source: 'mixed', speaker: undefined, text: '一小时后' })
    ]);
    expect(text).toContain('[0:00:00] 远端参会人：大家好');
    expect(text).toContain('[0:01:05] 陈工：开始吧');
    expect(text).toContain('[1:00:00] 发言人：一小时后');
  });

  it('keeps the prompt grounded and requests strict JSON', () => {
    const messages = buildMinutesMessages('测试会议', '[00:00] 发言人：内容');
    expect(messages[0].content).toContain('不得编造');
    expect(messages[0].content).toContain('严格合法的 JSON');
    expect(messages[1].content).toContain('actionItems');
    expect(messages[1].content).toContain('测试会议');
  });

  it('truncates very long transcripts in the middle', () => {
    const long = `${'A'.repeat(30_000)}${'B'.repeat(30_000)}`;
    const truncated = truncateTranscript(long, 10_000);
    expect(truncated.length).toBeLessThan(11_000);
    expect(truncated).toContain('中间部分已省略');
    expect(truncated.startsWith('A')).toBe(true);
    expect(truncated.endsWith('B')).toBe(true);
  });
});

describe('buildMarkdown', () => {
  const base: Meeting = {
    id: 'm1',
    subject: '联调评审会',
    startTime: '2026-12-29T02:00:00.000Z',
    durationSec: 2760,
    attendees: ['张三', '李四'],
    source: 'manual',
    status: 'ready',
    transcript: [segment({ startMs: 0, endMs: 5000, text: '大家好，开始评审。' })],
    createdAt: '2026-12-29T02:00:00.000Z',
    updatedAt: '2026-12-29T02:00:00.000Z'
  };

  it('renders an AI-generated minutes document with escaped tables', () => {
    const md = buildMarkdown({
      ...base,
      minutes: {
        generatedAt: '2026-12-29T03:00:00.000Z',
        mode: 'llm',
        model: 'deepseek-chat',
        overview: '评审了联调计划。',
        keyPoints: ['要点一'],
        decisions: [{ content: '采用方案 A', owner: '张三' }],
        actionItems: [{ task: '完成 A|B 联调', owner: '张三', dueDate: '本周五', priority: 'high' }],
        risks: [],
        highlights: ['关键原句']
      }
    });
    expect(md).toContain('# 联调评审会');
    expect(md).toContain('AI 生成（deepseek-chat）');
    expect(md).toContain('| 1 | 完成 A\\|B 联调 | 张三 | 本周五 | 高 |');
    expect(md).toContain('> 关键原句');
    expect(md).toContain('## 全文转写');
    expect(md).toContain('**00:00 · 远端参会人**');
    expect(md).toContain('由 TeMates 生成');
  });

  it('marks extractive minutes for human review and handles empty lists', () => {
    const md = buildMarkdown({
      ...base,
      minutes: {
        generatedAt: '2026-12-29T03:00:00.000Z',
        mode: 'extractive',
        overview: '概述。',
        keyPoints: [],
        decisions: [],
        actionItems: [],
        risks: [],
        highlights: []
      }
    });
    expect(md).toContain('基础提取模式（未经大模型润色，建议人工复核）');
    expect(md).toContain('本次会议未识别到明确的待办事项。');
    expect(md).toContain('本次会议未识别到明确的风险或阻塞项。');
  });
});

describe('stripEchoedPrefix', () => {
  it('removes a prompt tail echoed by the model', () => {
    expect(stripEchoedPrefix('今天讨论上线计划', '上线计划，明天提交测试报告')).toBe('明天提交测试报告');
    expect(stripEchoedPrefix('你好世界', '你好世界')).toBe('');
  });

  it('keeps unrelated text and ignores very short overlaps', () => {
    expect(stripEchoedPrefix('第一句', '第二句')).toBe('第二句');
    expect(stripEchoedPrefix('', '只有新内容')).toBe('只有新内容');
    expect(stripEchoedPrefix('第一句', '   ')).toBe('');
    expect(stripEchoedPrefix('甲乙丙丁', '丁戊')).toBe('丁戊');
  });
});
