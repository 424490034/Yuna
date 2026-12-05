// info MCP 管理工具远程地址校验与审计脱敏
// info 仅允许 https 或本机回环 http，禁止 localhost 与 URL 内凭证

import { SENSITIVE_KEY_PATTERN } from './constants';

// info 安全解析 URL（失败返回 null）
export function safeParseUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

// info 判断是否本机回环地址
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

// info 校验远程地址
export function validateUrl(
  raw: string | undefined,
):
  | { ok: true; url: string; loopback: boolean }
  | { ok: false; errorCode: 'invalid_url' | 'credentials_not_accepted'; error: string } {
  const url = typeof raw === 'string' ? raw.trim() : '';
  if (!url) {
    return { ok: false, errorCode: 'invalid_url', error: '远程传输必须提供 url' };
  }
  const parsed = safeParseUrl(url);
  if (!parsed) {
    return { ok: false, errorCode: 'invalid_url', error: `无法解析的 url: ${url}` };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, errorCode: 'invalid_url', error: '仅支持 http/https 地址' };
  }
  if (parsed.username || parsed.password) {
    return {
      ok: false,
      errorCode: 'credentials_not_accepted',
      error: 'url 禁止携带用户名或密码等凭证',
    };
  }
  if (parsed.hostname.toLowerCase() === 'localhost') {
    return {
      ok: false,
      errorCode: 'invalid_url',
      error: '禁止使用 localhost，本机地址请写 127.0.0.1',
    };
  }
  const loopback = isLoopbackHost(parsed.hostname);
  if (parsed.protocol === 'http:' && !loopback) {
    return {
      ok: false,
      errorCode: 'invalid_url',
      error: '远程地址必须使用 https，明文 http 仅允许本机回环地址',
    };
  }
  return { ok: true, url, loopback };
}

// info 审计地址脱敏（去用户信息，敏感查询参数打码）
export function redactUrlForAudit(raw: string | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const parsed = safeParseUrl(raw);
  if (!parsed) {
    return undefined;
  }
  if (parsed.username || parsed.password) {
    parsed.username = '';
    parsed.password = '';
  }
  for (const key of Array.from(parsed.searchParams.keys())) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      parsed.searchParams.set(key, '***');
    }
  }
  return parsed.toString();
}
