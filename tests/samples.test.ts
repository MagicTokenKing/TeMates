import { describe, expect, it } from 'vitest';
import type { Meeting } from '../shared/types';
import { splitSampleMeetings, visibleMeetings } from '../electron/lib/samples';

function meeting(id: string, isSample?: boolean): Meeting {
  return {
    id,
    subject: id,
    startTime: '2026-12-29T02:00:00.000Z',
    attendees: [],
    source: 'manual',
    status: 'scheduled',
    ...(isSample ? { isSample: true } : {}),
    transcript: [],
    createdAt: '2026-12-29T02:00:00.000Z',
    updatedAt: '2026-12-29T02:00:00.000Z'
  };
}

describe('splitSampleMeetings', () => {
  it('separates demo records from real meetings', () => {
    const result = splitSampleMeetings([meeting('real-1'), meeting('demo-1', true), meeting('real-2')]);
    expect(result.kept.map((item) => item.id)).toEqual(['real-1', 'real-2']);
    expect(result.removed.map((item) => item.id)).toEqual(['demo-1']);
  });

  it('keeps everything when no demo records exist', () => {
    const all = [meeting('a'), meeting('b')];
    const result = splitSampleMeetings(all);
    expect(result.removed).toEqual([]);
    expect(result.kept).toEqual(all);
  });
});

describe('visibleMeetings', () => {
  it('hides demo records from the UI unless the dev flag is set', () => {
    const all = [meeting('real'), meeting('demo', true)];
    expect(visibleMeetings(all, false).map((item) => item.id)).toEqual(['real']);
    expect(visibleMeetings(all, true).map((item) => item.id)).toEqual(['real', 'demo']);
  });
});
