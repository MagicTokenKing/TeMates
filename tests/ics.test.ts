import { describe, expect, it } from 'vitest';
import { extractTeamsJoinUrl, normalizeIcsUrl, parseIcsEvents } from '../electron/integrations/ics';

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//TeMates Test//EN
CALSCALE:GREGORIAN
BEGIN:VEVENT
UID:one@test
DTSTAMP:20261201T000000Z
DTSTART:20261229T060000Z
DTEND:20261229T070000Z
SUMMARY:Teams 周会
DESCRIPTION:Join: https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%22Tid%22%3a%22x%22%7d&amp;foo=bar
LOCATION:Microsoft Teams Meeting
ATTENDEE;CN=张三:mailto:zhang@example.com
ATTENDEE;CN=李四:mailto:li@example.com
ATTENDEE;CN=张三:mailto:zhang2@example.com
ORGANIZER;CN=王五:mailto:wang@example.com
END:VEVENT
BEGIN:VEVENT
UID:allday@test
DTSTAMP:20261201T000000Z
DTSTART;VALUE=DATE:20261230
DTEND;VALUE=DATE:20261231
SUMMARY:假期
END:VEVENT
BEGIN:VEVENT
UID:cancelled@test
DTSTAMP:20261201T000000Z
DTSTART:20261230T060000Z
DTEND:20261230T070000Z
SUMMARY:已取消会议
STATUS:CANCELLED
END:VEVENT
BEGIN:VEVENT
UID:rec@test
DTSTAMP:20261201T000000Z
DTSTART:20261228T020000Z
DTEND:20261228T030000Z
RRULE:FREQ=DAILY;COUNT=4
EXDATE:20261230T020000Z
SUMMARY:每日站会
DESCRIPTION:https://teams.live.com/meet/1234567890
END:VEVENT
END:VCALENDAR`;

describe('extractTeamsJoinUrl', () => {
  it('extracts and decodes Teams links from ICS/HTML text', () => {
    const url = extractTeamsJoinUrl(
      'Join here: https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%22Tid%22%3a%22x%22%7d&amp;foo=bar',
      undefined
    );
    expect(url).toContain('https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc');
    expect(url).toContain('&foo=bar');
    expect(url).not.toContain('&amp;');
  });

  it('extracts teams.live.com and companies links, ignoring non-Teams URLs', () => {
    expect(extractTeamsJoinUrl('Meeting https://teams.live.com/meet/1234567890.')).toBe('https://teams.live.com/meet/1234567890');
    expect(extractTeamsJoinUrl('https://example.com/meeting')).toBeUndefined();
    expect(extractTeamsJoinUrl(null, '')).toBeUndefined();
  });
});

describe('normalizeIcsUrl', () => {
  it('converts webcal links and validates protocol', () => {
    expect(normalizeIcsUrl('webcal://outlook.office365.com/owa/calendar/x/calendar.ics')).toBe(
      'https://outlook.office365.com/owa/calendar/x/calendar.ics'
    );
    expect(() => normalizeIcsUrl('ftp://example.com/calendar.ics')).toThrow(/格式不正确/);
    expect(() => normalizeIcsUrl('   ')).toThrow(/请填写/);
  });
});

describe('parseIcsEvents', () => {
  const now = new Date('2026-12-29T00:00:00Z');
  const events = parseIcsEvents(ICS, { now, pastDays: 2, futureDays: 30 });

  it('parses a normal Teams meeting with attendees, organizer and join link', () => {
    const event = events.find((item) => item.externalId === 'one@test');
    expect(event).toBeDefined();
    expect(event).toMatchObject({
      subject: 'Teams 周会',
      startTime: '2026-12-29T06:00:00.000Z',
      endTime: '2026-12-29T07:00:00.000Z',
      attendees: ['张三', '李四'],
      organizer: '王五',
      source: 'ics'
    });
    expect(event?.joinUrl).toBe(
      'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%22Tid%22%3a%22x%22%7d&foo=bar'
    );
  });

  it('skips all-day and cancelled events', () => {
    expect(events.some((item) => item.externalId === 'allday@test')).toBe(false);
    expect(events.some((item) => item.externalId === 'cancelled@test')).toBe(false);
  });

  it('expands recurring events inside the window and applies EXDATE', () => {
    const recurring = events.filter((item) => item.externalId.startsWith('rec@test#'));
    expect(recurring.map((item) => item.startTime)).toEqual([
      '2026-12-28T02:00:00.000Z',
      '2026-12-29T02:00:00.000Z',
      '2026-12-31T02:00:00.000Z'
    ]);
    expect(recurring[0].joinUrl).toBe('https://teams.live.com/meet/1234567890');
    expect(recurring[0].subject).toBe('每日站会');
  });

  it('sorts results by start time and respects the window', () => {
    const times = events.map((item) => new Date(item.startTime).getTime());
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    const narrow = parseIcsEvents(ICS, { now, pastDays: 0, futureDays: 0 });
    expect(narrow.every((item) => item.startTime.startsWith('2026-12-29'))).toBe(true);
  });
});
