// info 内嵌浏览器 Cookie 读写动作（主进程直接读取 session）

import type { Cookie } from 'electron';
import {
  buildCookieSetDetails,
  mapBrowserCookies,
} from './browserCookieStore';
import type {
  BrowserSurfaceActionInput,
  BrowserSurfaceActionResult,
  BrowserSurfaceTarget,
} from './browserSurfaceTypes';

/** 读取全部 Cookie（可按 url 过滤） */
export async function handleCookiesGetAll(
  target: BrowserSurfaceTarget,
  input: BrowserSurfaceActionInput,
): Promise<BrowserSurfaceActionResult> {
  const filter = input.url ? { url: input.url } : {};
  const cookies = await target.webContents.session.cookies.get(filter);
  const mapped = mapBrowserCookies(cookies as Cookie[]);
  return { ok: true, result: { total: mapped.length, cookies: mapped } };
}

/** 写入单条 Cookie */
export async function handleCookiesSet(
  target: BrowserSurfaceTarget,
  input: BrowserSurfaceActionInput,
): Promise<BrowserSurfaceActionResult> {
  if (!input.cookie || typeof input.cookie !== 'object') {
    return { ok: false, error: 'cookie is required for cookiesSet' };
  }
  const raw = input.cookie as Record<string, unknown>;
  if (typeof raw.name !== 'string' || typeof raw.value !== 'string') {
    return { ok: false, error: 'cookie.name and cookie.value are required' };
  }
  const details = buildCookieSetDetails(
    {
      name: raw.name,
      value: raw.value,
      domain: typeof raw.domain === 'string' ? raw.domain : undefined,
      path: typeof raw.path === 'string' ? raw.path : undefined,
      secure: raw.secure === true,
      httpOnly: raw.httpOnly === true,
      expirationDate:
        typeof raw.expirationDate === 'number' ? raw.expirationDate : undefined,
      sameSite: typeof raw.sameSite === 'string' ? raw.sameSite : undefined,
      url: typeof raw.url === 'string' ? raw.url : undefined,
    },
    target.webContents.getURL(),
  );
  await target.webContents.session.cookies.set(details);
  return { ok: true, result: { cookie: details } };
}

/** 清除 Cookie（可按 url 过滤） */
export async function handleCookiesClear(
  target: BrowserSurfaceTarget,
  input: BrowserSurfaceActionInput,
): Promise<BrowserSurfaceActionResult> {
  const filter = input.url ? { url: input.url } : {};
  const cookies = await target.webContents.session.cookies.get(filter);
  let removed = 0;
  for (const cookie of cookies) {
    const domain = (cookie.domain ?? '').replace(/^\./, '');
    if (!domain) {
      continue;
    }
    const url = `http${cookie.secure ? 's' : ''}://${domain}${cookie.path ?? '/'}`;
    await target.webContents.session.cookies.remove(url, cookie.name);
    removed += 1;
  }
  return { ok: true, result: { removed } };
}
