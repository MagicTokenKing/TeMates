import crypto from 'node:crypto';
import http from 'node:http';
import type { GraphConnectResult } from '../../shared/types';
import type { JsonFile } from '../lib/store';
import type { SecretCodec } from '../lib/secrets';
import { extractTeamsJoinUrl, type CalendarEvent } from './ics';

export interface GraphConfig {
  clientId: string;
  tenantId: string;
  redirectUri: string;
}

interface StoredGraphToken {
  encrypted: string;
}

interface GraphTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  account: string;
  clientId: string;
  tenantId: string;
}

interface GraphEventItem {
  id?: string;
  subject?: string;
  start?: { dateTime?: string; timeZone?: string };
  end?: { dateTime?: string; timeZone?: string };
  attendees?: Array<{ emailAddress?: { name?: string; address?: string } }>;
  organizer?: { emailAddress?: { name?: string; address?: string } };
  onlineMeeting?: { joinUrl?: string } | null;
  onlineMeetingUrl?: string | null;
  location?: { displayName?: string };
  bodyPreview?: string;
  isCancelled?: boolean;
}

const CALLBACK_PORT = 53682;
const SCOPES = 'offline_access User.Read Calendars.Read';

function base64Url(buffer: Buffer): string {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function normalizeTenant(tenantId: string): string {
  const tenant = (tenantId || 'common').trim() || 'common';
  if (!/^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(tenant)) {
    throw new Error('租户 ID 格式不正确（可填写 common、organizations 或租户 GUID/域名）');
  }
  return tenant;
}

function authority(tenant: string): string {
  return `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0`;
}

/** Converts Graph dateTime values (which may omit a zone or carry 7 fractional digits) to ISO UTC. */
export function parseGraphDateTime(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?$/.exec(value.trim());
  if (!match) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
  }
  const fraction = (match[2] ?? '').padEnd(3, '0').slice(0, 3);
  // Requests set Prefer: outlook.timezone="UTC", so zone-less values are UTC.
  const zone = match[3] ?? 'Z';
  const parsed = new Date(`${match[1]}.${fraction}${zone}`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

export function graphEventToCalendarEvent(item: GraphEventItem): CalendarEvent | null {
  if (!item || !item.id || item.isCancelled) return null;
  const startTime = parseGraphDateTime(item.start?.dateTime);
  if (!startTime) return null;
  const endTime = parseGraphDateTime(item.end?.dateTime);
  const joinUrl =
    item.onlineMeeting?.joinUrl ||
    item.onlineMeetingUrl ||
    extractTeamsJoinUrl(item.bodyPreview, item.location?.displayName) ||
    undefined;
  const attendees: string[] = [];
  const seen = new Set<string>();
  for (const attendee of item.attendees ?? []) {
    const name = attendee?.emailAddress?.name?.trim() || attendee?.emailAddress?.address?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    attendees.push(name);
  }
  const organizer = item.organizer?.emailAddress?.name?.trim() || item.organizer?.emailAddress?.address?.trim() || undefined;
  return {
    externalId: `graph:${item.id}`,
    subject: item.subject?.trim() || '未命名会议',
    startTime,
    ...(endTime ? { endTime } : {}),
    ...(joinUrl ? { joinUrl } : {}),
    attendees,
    ...(organizer ? { organizer } : {}),
    source: 'graph'
  };
}

function callbackHtml(title: string, message: string, ok: boolean): string {
  const accent = ok ? '#107C10' : '#C50F1F';
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F5F5FA;color:#242424;font-family:"Segoe UI","Microsoft YaHei UI","Microsoft YaHei",sans-serif;}
  main{max-width:460px;padding:40px 44px;background:#FFFFFF;border:1px solid #E5E3F0;border-radius:18px;box-shadow:0 18px 50px -24px rgba(59,58,140,.35);text-align:center;}
  .dot{width:46px;height:46px;border-radius:50%;background:${accent};margin:0 auto 18px;}
  h1{font-size:24px;margin:0 0 12px;font-weight:700;}
  p{font-size:16px;line-height:1.7;margin:0;color:#424242;}
  small{display:block;margin-top:18px;color:#8A8886;font-size:13px;letter-spacing:.08em;}
</style></head>
<body><main><div class="dot"></div><h1>${title}</h1><p>${message}</p><small>TeMates · Microsoft Teams 会议纪要</small></main></body></html>`;
}

export class GraphClient {
  constructor(
    private readonly tokenFile: JsonFile<StoredGraphToken>,
    private readonly codec: SecretCodec
  ) {}

  private loadTokens(): GraphTokens | null {
    const stored = this.tokenFile.read();
    if (!stored?.encrypted) return null;
    const json = this.codec.decrypt(stored.encrypted);
    if (!json) return null;
    try {
      const tokens = JSON.parse(json) as GraphTokens;
      return tokens.accessToken && tokens.refreshToken ? tokens : null;
    } catch {
      return null;
    }
  }

  private saveTokens(tokens: GraphTokens): void {
    this.tokenFile.write({ encrypted: this.codec.encrypt(JSON.stringify(tokens)) });
  }

  getStatus(): { connected: boolean; account: string } {
    const tokens = this.loadTokens();
    return { connected: Boolean(tokens), account: tokens?.account ?? '' };
  }

  disconnect(): void {
    this.tokenFile.write({ encrypted: '' });
  }

  async connect(
    config: GraphConfig,
    openExternal: (url: string) => Promise<void>
  ): Promise<GraphConnectResult> {
    const clientId = config.clientId.trim();
    if (!clientId) return { ok: false, message: '请先填写并保存 Azure 应用（客户端）ID' };
    let tenant: string;
    try {
      tenant = normalizeTenant(config.tenantId);
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
    const redirectUri = config.redirectUri;

    const verifier = base64Url(crypto.randomBytes(64));
    const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
    const state = base64Url(crypto.randomBytes(24));
    const authorizeUrl = new URL(`${authority(tenant)}/authorize`);
    authorizeUrl.searchParams.set('client_id', clientId);
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('redirect_uri', redirectUri);
    authorizeUrl.searchParams.set('response_mode', 'query');
    authorizeUrl.searchParams.set('scope', SCOPES);
    authorizeUrl.searchParams.set('state', state);
    authorizeUrl.searchParams.set('code_challenge', challenge);
    authorizeUrl.searchParams.set('code_challenge_method', 'S256');
    authorizeUrl.searchParams.set('prompt', 'select_account');

    let resolveCallback!: (code: string) => void;
    let rejectCallback!: (error: Error) => void;
    let callbackSettled = false;
    const callbackPromise = new Promise<string>((resolve, reject) => {
      resolveCallback = resolve;
      rejectCallback = reject;
    });

    const server = http.createServer((request, response) => {
      try {
        const incoming = new URL(request.url ?? '/', `http://localhost:${CALLBACK_PORT}`);
        if (incoming.pathname !== '/callback') {
          response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          response.end('Not found');
          return;
        }
        const returnedState = incoming.searchParams.get('state') ?? '';
        const error = incoming.searchParams.get('error');
        const errorDescription = incoming.searchParams.get('error_description') ?? error ?? '';
        const code = incoming.searchParams.get('code') ?? '';

        const reply = (status: number, title: string, message: string, ok: boolean) => {
          response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          response.end(callbackHtml(title, message, ok));
        };

        if (!callbackSettled && returnedState !== state) {
          callbackSettled = true;
          reply(400, '授权校验失败', '回调 state 不匹配，请关闭此页面并返回 TeMates 重新连接。', false);
          rejectCallback(new Error('授权回调校验失败（state 不匹配），请重试'));
          return;
        }
        if (error) {
          if (!callbackSettled) {
            callbackSettled = true;
            rejectCallback(new Error(`Microsoft 授权失败：${errorDescription.slice(0, 300)}`));
          }
          reply(400, '授权未完成', `Microsoft 返回：${escapeHtml(errorDescription.slice(0, 300))}`, false);
          return;
        }
        if (!code) {
          if (!callbackSettled) {
            callbackSettled = true;
            rejectCallback(new Error('未收到 Microsoft 授权码'));
          }
          reply(400, '授权未完成', '未收到授权码，请返回 TeMates 重试。', false);
          return;
        }
        if (!callbackSettled) {
          callbackSettled = true;
          resolveCallback(code);
        }
        reply(200, 'Microsoft 账户已连接', '授权已完成，您可以关闭此页面并返回 TeMates 同步 Teams 日历。', true);
      } catch (error) {
        response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('TeMates callback error');
        if (!callbackSettled) {
          callbackSettled = true;
          rejectCallback(error instanceof Error ? error : new Error(String(error)));
        }
      }
    });

    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (error: NodeJS.ErrnoException) => {
          if (error.code === 'EADDRINUSE') {
            reject(new Error(`本地回调端口 ${CALLBACK_PORT} 已被占用，请关闭占用该端口的程序后重试`));
          } else {
            reject(new Error(`无法启动本地授权回调服务：${error.message}`));
          }
        };
        server.once('error', onError);
        server.listen(CALLBACK_PORT, () => {
          server.removeListener('error', onError);
          resolve();
        });
      });

      await openExternal(authorizeUrl.toString());

      const code = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => {
          if (!callbackSettled) {
            callbackSettled = true;
            reject(new Error('等待 Microsoft 登录超时（5 分钟），请重新连接'));
          }
        }, 300_000);
        callbackPromise.then(
          (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          (error) => {
            clearTimeout(timer);
            reject(error);
          }
        );
      });

      const tokenResponse = await fetch(`${authority(tenant)}/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          code_verifier: verifier,
          scope: SCOPES
        }),
        signal: AbortSignal.timeout(30_000)
      });
      const tokenText = await tokenResponse.text();
      let tokenData: Record<string, unknown>;
      try {
        tokenData = JSON.parse(tokenText) as Record<string, unknown>;
      } catch {
        throw new Error('Microsoft 令牌服务返回了无法解析的内容');
      }
      if (!tokenResponse.ok) {
        throw new Error(`换取 Microsoft 令牌失败：${describeOAuthError(tokenData)}`);
      }
      const accessToken = typeof tokenData.access_token === 'string' ? tokenData.access_token : '';
      const refreshToken = typeof tokenData.refresh_token === 'string' ? tokenData.refresh_token : '';
      const expiresIn = typeof tokenData.expires_in === 'number' ? tokenData.expires_in : 3600;
      if (!accessToken) throw new Error('Microsoft 未返回访问令牌，请检查应用权限配置');

      let account = 'Microsoft 账户';
      try {
        const profileResponse = await fetch('https://graph.microsoft.com/v1.0/me?$select=displayName,userPrincipalName,mail', {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(20_000)
        });
        if (profileResponse.ok) {
          const profile = (await profileResponse.json()) as { displayName?: string; mail?: string; userPrincipalName?: string };
          account = profile.displayName?.trim() || profile.mail?.trim() || profile.userPrincipalName?.trim() || account;
        }
      } catch {
        /* profile is nice-to-have; token is still usable */
      }

      this.saveTokens({
        accessToken,
        refreshToken,
        expiresAt: Date.now() + expiresIn * 1000,
        account,
        clientId,
        tenantId: tenant
      });
      return { ok: true, message: `已连接 Microsoft 账户：${account}`, account };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    } finally {
      // Do not wait for browser keep-alive sockets before closing the callback server.
      try {
        server.closeAllConnections?.();
      } catch {
        /* ignore */
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  private async refreshAccessToken(config: GraphConfig, tokens: GraphTokens): Promise<GraphTokens> {
    const tenant = normalizeTenant(tokens.tenantId || config.tenantId);
    const clientId = config.clientId.trim() || tokens.clientId;
    const response = await fetch(`${authority(tenant)}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: tokens.refreshToken,
        scope: SCOPES
      }),
      signal: AbortSignal.timeout(30_000)
    });
    const text = await response.text();
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error('Microsoft 令牌刷新返回了无法解析的内容');
    }
    if (!response.ok) {
      this.disconnect();
      throw new Error(`Microsoft 登录已过期，请重新连接（${describeOAuthError(data)}）`);
    }
    const accessToken = typeof data.access_token === 'string' ? data.access_token : '';
    if (!accessToken) throw new Error('Microsoft 未返回新的访问令牌');
    const refreshed: GraphTokens = {
      ...tokens,
      accessToken,
      refreshToken: typeof data.refresh_token === 'string' && data.refresh_token ? data.refresh_token : tokens.refreshToken,
      expiresAt: Date.now() + (typeof data.expires_in === 'number' ? data.expires_in : 3600) * 1000
    };
    this.saveTokens(refreshed);
    return refreshed;
  }

  /** Returns a valid access token, refreshing it when needed. */
  async ensureAccessToken(config: GraphConfig): Promise<string> {
    const tokens = this.loadTokens();
    if (!tokens) throw new Error('尚未连接 Microsoft 账户');
    if (tokens.expiresAt - 60_000 > Date.now()) return tokens.accessToken;
    const refreshed = await this.refreshAccessToken(config, tokens);
    return refreshed.accessToken;
  }

  async fetchCalendar(config: GraphConfig, options: { now?: Date; pastDays?: number; futureDays?: number } = {}): Promise<CalendarEvent[]> {
    const now = options.now ?? new Date();
    const start = new Date(now.getTime() - (options.pastDays ?? 2) * 86_400_000);
    const end = new Date(now.getTime() + (options.futureDays ?? 30) * 86_400_000);
    const params = new URLSearchParams({
      startDateTime: start.toISOString(),
      endDateTime: end.toISOString(),
      $select: 'subject,start,end,attendees,organizer,onlineMeeting,onlineMeetingUrl,location,bodyPreview,isOnlineMeeting,isCancelled,webLink',
      $orderby: 'start/dateTime',
      $top: '100'
    });
    let nextUrl: string | null = `https://graph.microsoft.com/v1.0/me/calendarView?${params.toString()}`;
    const events: CalendarEvent[] = [];
    const seen = new Set<string>();
    let token = await this.ensureAccessToken(config);
    let page = 0;

    while (nextUrl && page < 6) {
      page += 1;
      let response = await this.graphGet(nextUrl, token);
      if (response.status === 401) {
        const tokens = this.loadTokens();
        if (!tokens) throw new Error('Microsoft 登录已失效，请重新连接');
        token = (await this.refreshAccessToken(config, tokens)).accessToken;
        response = await this.graphGet(nextUrl, token);
      }
      // Some mailboxes reject $orderby on calendarView; retry once without it.
      if (response.status === 400) {
        const fallback = new URL(nextUrl);
        if (fallback.searchParams.has('$orderby')) {
          fallback.searchParams.delete('$orderby');
          response = await this.graphGet(fallback.toString(), token);
        }
      }
      const text = await response.text();
      if (!response.ok) {
        let detail = text.slice(0, 200);
        try {
          const parsed = JSON.parse(text) as { error?: { message?: string; code?: string } };
          detail = parsed.error?.message || parsed.error?.code || detail;
        } catch {
          /* keep raw text */
        }
        throw new Error(`读取 Teams 日历失败（HTTP ${response.status}）：${detail.slice(0, 300)}`);
      }
      let payload: { value?: GraphEventItem[]; '@odata.nextLink'?: string };
      try {
        payload = JSON.parse(text) as typeof payload;
      } catch {
        throw new Error('Microsoft Graph 返回了无法解析的日历数据');
      }
      for (const item of payload.value ?? []) {
        const event = graphEventToCalendarEvent(item);
        if (!event || seen.has(event.externalId)) continue;
        seen.add(event.externalId);
        events.push(event);
      }
      const candidate = payload['@odata.nextLink'];
      if (candidate) {
        try {
          const parsedNext = new URL(candidate);
          // Never send a bearer token to a host other than Microsoft Graph.
          nextUrl = parsedNext.hostname === 'graph.microsoft.com' ? candidate : null;
        } catch {
          nextUrl = null;
        }
      } else {
        nextUrl = null;
      }
    }

    return events.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
  }

  private graphGet(url: string, token: string): Promise<Response> {
    return fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        Prefer: 'outlook.timezone="UTC"'
      },
      signal: AbortSignal.timeout(30_000)
    });
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

function describeOAuthError(data: Record<string, unknown>): string {
  const description = typeof data.error_description === 'string' ? data.error_description : '';
  const code = typeof data.error === 'string' ? data.error : '';
  if (description) return description.replace(/\s+/g, ' ').slice(0, 300);
  return code || '未知错误';
}
