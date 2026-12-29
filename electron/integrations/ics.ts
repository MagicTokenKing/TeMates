import ical from 'node-ical';
import type { VEvent } from 'node-ical';
import { addDays } from '../../shared/format';

export interface CalendarEvent {
  externalId: string;
  subject: string;
  startTime: string;
  endTime?: string;
  joinUrl?: string;
  attendees: string[];
  organizer?: string;
  source: 'ics' | 'graph';
}

export interface ParseIcsOptions {
  now?: Date;
  pastDays?: number;
  futureDays?: number;
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value && typeof value === 'object' && 'val' in value) {
    const inner = (value as { val?: unknown }).val;
    return typeof inner === 'string' ? inner : '';
  }
  return '';
}

function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

const TEAMS_URL_RE = /https:\/\/(?:teams\.microsoft\.com|teams\.live\.com|teams\.microsoft\.us)\/[^\s<>"'\]\)]+/i;

/** Extracts the first Teams join link from arbitrary text (URL, HTML, ICS description). */
export function extractTeamsJoinUrl(...texts: Array<string | undefined | null>): string | undefined {
  for (const text of texts) {
    if (!text) continue;
    const decoded = decodeEntities(String(text));
    const match = TEAMS_URL_RE.exec(decoded);
    if (match) {
      return match[0].replace(/[.,;]+$/, '').replace(/&amp;/gi, '&');
    }
  }
  return undefined;
}

function collectTeamsUrl(event: VEvent): string | undefined {
  const record = event as unknown as Record<string, unknown>;
  const candidates: string[] = [];
  candidates.push(textOf(event.url));
  candidates.push(textOf(event.description));
  candidates.push(textOf(event.location));
  for (const [key, value] of Object.entries(record)) {
    if (/teams|skype|online|meetingurl|joinurl/i.test(key)) {
      candidates.push(textOf(value));
    }
  }
  return extractTeamsJoinUrl(...candidates);
}

function collectAttendees(event: VEvent): string[] {
  const raw = event.attendee;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    let name = '';
    if (typeof item === 'string') {
      name = item.replace(/^mailto:/i, '');
    } else if (item && typeof item === 'object') {
      const params = (item as { params?: Record<string, unknown> }).params;
      const cn = params?.CN;
      const value = (item as { val?: unknown }).val;
      name = typeof cn === 'string' && cn.trim() ? cn.trim() : typeof value === 'string' ? value.replace(/^mailto:/i, '') : '';
    }
    if (name && !seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase());
      result.push(name);
    }
  }
  return result;
}

function collectOrganizer(event: VEvent): string | undefined {
  const organizer = event.organizer;
  if (!organizer) return undefined;
  if (typeof organizer === 'string') return organizer.replace(/^mailto:/i, '') || undefined;
  if (typeof organizer === 'object') {
    const params = (organizer as { params?: Record<string, unknown> }).params;
    const cn = params?.CN;
    if (typeof cn === 'string' && cn.trim()) return cn.trim();
    const value = (organizer as { val?: unknown }).val;
    if (typeof value === 'string') return value.replace(/^mailto:/i, '') || undefined;
  }
  return undefined;
}

function isCancelled(event: VEvent): boolean {
  const status = textOf(event.status).toUpperCase();
  return status === 'CANCELLED';
}

/**
 * Parses an ICS calendar and returns meeting-like events inside the window.
 * Recurring events are expanded with EXDATE / RECURRENCE-ID overrides applied.
 */
export function parseIcsEvents(icsText: string, options: ParseIcsOptions = {}): CalendarEvent[] {
  const now = options.now ?? new Date();
  const windowStart = addDays(now, -(options.pastDays ?? 2));
  const windowEnd = addDays(now, options.futureDays ?? 30);
  const parsed = ical.sync.parseICS(icsText) as unknown as Record<string, unknown>;
  const events: CalendarEvent[] = [];
  const seen = new Set<string>();

  const pushInstance = (start: Date, end: Date | undefined, event: VEvent, recurring: boolean) => {
    if (Number.isNaN(start.getTime())) return;
    if (start < windowStart || start > windowEnd) return;
    if (isCancelled(event)) return;
    const record = event as unknown as Record<string, unknown>;
    if (record.transparency === 'TRANSPARENT') return;
    // Skip all-day entries (holidays, leave, reminders) — they are not recordable meetings.
    if (event.datetype === 'date' || (start as unknown as { dateOnly?: boolean }).dateOnly) return;

    const uid = textOf(event.uid) || `event-${start.getTime()}`;
    const externalId = recurring ? `${uid}#${start.toISOString()}` : uid;
    if (seen.has(externalId)) return;
    seen.add(externalId);

    const subject = textOf(event.summary).trim() || '未命名会议';
    const startTime = start.toISOString();
    const endIso = end && !Number.isNaN(end.getTime()) ? end.toISOString() : undefined;
    const joinUrl = collectTeamsUrl(event);
    const organizer = collectOrganizer(event);
    events.push({
      externalId,
      subject,
      startTime,
      ...(endIso ? { endTime: endIso } : {}),
      ...(joinUrl ? { joinUrl } : {}),
      attendees: collectAttendees(event),
      ...(organizer ? { organizer } : {}),
      source: 'ics'
    });
  };

  for (const component of Object.values(parsed)) {
    if (!component || typeof component !== 'object') continue;
    if ((component as { type?: string }).type !== 'VEVENT') continue;
    const event = component as VEvent;
    if (!event.start) continue;
    const recurring = Boolean(event.rrule);
    if (recurring) {
      try {
        const instances = ical.expandRecurringEvent(event, {
          from: windowStart,
          to: windowEnd,
          includeOverrides: true,
          excludeExdates: true,
          expandOngoing: true
        });
        for (const instance of instances) {
          const start = new Date(instance.start);
          const end = instance.end ? new Date(instance.end) : undefined;
          pushInstance(start, end, instance.event ?? event, true);
        }
      } catch {
        // If a malformed RRULE cannot be expanded, fall back to its first occurrence.
        const start = new Date(event.start);
        const end = event.end ? new Date(event.end) : undefined;
        pushInstance(start, end, event, true);
      }
    } else {
      const start = new Date(event.start);
      const end = event.end ? new Date(event.end) : undefined;
      pushInstance(start, end, event, false);
    }
  }

  return events.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
}

export function normalizeIcsUrl(raw: string): string {
  let url = raw.trim();
  if (!url) throw new Error('请填写 ICS 日历订阅地址');
  if (/^webcal:\/\//i.test(url)) url = url.replace(/^webcal:\/\//i, 'https://');
  // Reject explicit non-HTTP schemes (ftp://, file://, javascript: ...) instead of prefixing https://.
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^https?:\/\//i.test(url)) {
    throw new Error('ICS 日历地址格式不正确（仅支持 http/https/webcal）');
  }
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('bad protocol');
    return parsed.toString();
  } catch {
    throw new Error('ICS 日历地址格式不正确');
  }
}

export async function fetchIcsEvents(url: string, options: ParseIcsOptions = {}): Promise<CalendarEvent[]> {
  const target = normalizeIcsUrl(url);
  let response: Response;
  try {
    response = await fetch(target, {
      method: 'GET',
      redirect: 'follow',
      headers: { Accept: 'text/calendar, text/plain, */*', 'User-Agent': 'TeMates/1.0' },
      signal: AbortSignal.timeout(25_000)
    });
  } catch (error) {
    throw new Error(`无法获取 ICS 日历：${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) {
    throw new Error(`获取 ICS 日历失败（HTTP ${response.status}）。请确认订阅链接有效且未过期`);
  }
  const text = await response.text();
  if (!/BEGIN:VCALENDAR/i.test(text)) {
    throw new Error('返回内容不是有效的 ICS 日历，请检查订阅链接（不要使用网页版日历地址）');
  }
  return parseIcsEvents(text, options);
}
