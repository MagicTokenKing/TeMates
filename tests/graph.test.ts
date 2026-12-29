import { describe, expect, it } from 'vitest';
import { graphEventToCalendarEvent, parseGraphDateTime } from '../electron/integrations/msgraph';

describe('parseGraphDateTime', () => {
  it('treats zone-less Graph values as UTC and handles 7 fractional digits', () => {
    expect(parseGraphDateTime('2026-12-29T06:00:00.0000000')).toBe('2026-12-29T06:00:00.000Z');
    expect(parseGraphDateTime('2026-12-29T14:00:00.1234567+08:00')).toBe('2026-12-29T06:00:00.123Z');
    expect(parseGraphDateTime('2026-12-29T06:00:00Z')).toBe('2026-12-29T06:00:00.000Z');
  });

  it('returns undefined for missing or invalid values', () => {
    expect(parseGraphDateTime(undefined)).toBeUndefined();
    expect(parseGraphDateTime('not-a-date')).toBeUndefined();
  });
});

describe('graphEventToCalendarEvent', () => {
  const baseItem = {
    id: 'AAMkAGI2',
    subject: '  Teams 设计评审  ',
    start: { dateTime: '2026-12-29T06:00:00.0000000', timeZone: 'UTC' },
    end: { dateTime: '2026-12-29T07:00:00.0000000', timeZone: 'UTC' },
    attendees: [
      { emailAddress: { name: '张三', address: 'zhang@example.com' } },
      { emailAddress: { name: '张三', address: 'zhang@example.com' } },
      { emailAddress: { name: '', address: 'li@example.com' } }
    ],
    organizer: { emailAddress: { name: '王五', address: 'wang@example.com' } },
    onlineMeeting: { joinUrl: 'https://teams.microsoft.com/l/meetup-join/abc' },
    bodyPreview: 'Agenda',
    isCancelled: false
  };

  it('converts a Graph event into a calendar event', () => {
    expect(graphEventToCalendarEvent(baseItem)).toEqual({
      externalId: 'graph:AAMkAGI2',
      subject: 'Teams 设计评审',
      startTime: '2026-12-29T06:00:00.000Z',
      endTime: '2026-12-29T07:00:00.000Z',
      joinUrl: 'https://teams.microsoft.com/l/meetup-join/abc',
      attendees: ['张三', 'li@example.com'],
      organizer: '王五',
      source: 'graph'
    });
  });

  it('falls back to a Teams link in the body preview', () => {
    const event = graphEventToCalendarEvent({
      ...baseItem,
      onlineMeeting: null,
      onlineMeetingUrl: null,
      bodyPreview: '点击加入：https://teams.microsoft.com/l/meetup-join/from-body'
    });
    expect(event?.joinUrl).toBe('https://teams.microsoft.com/l/meetup-join/from-body');
  });

  it('ignores cancelled or incomplete events', () => {
    expect(graphEventToCalendarEvent({ ...baseItem, isCancelled: true })).toBeNull();
    expect(graphEventToCalendarEvent({ ...baseItem, id: '' })).toBeNull();
    expect(graphEventToCalendarEvent({ ...baseItem, start: {} })).toBeNull();
  });
});
