import type { Request } from 'express';
import type { SessionCookieConfig } from '../config';

/**
 * 解析 Cookie 请求头
 * @param header 原始 Cookie 头
 * @returns 键值表
 */
const parseCookieHeader = (header: string): Record<string, string> => {
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) {
      continue;
    }
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!name || name in result) {
      continue;
    }
    try {
      result[name] = decodeURIComponent(value);
    } catch {
      result[name] = value;
    }
  }
  return result;
};

/**
 * 读取会话 Cookie
 * @param req 请求
 * @param cookieName Cookie 名称
 * @returns 会话令牌或空字符串
 */
export const readSessionCookie = (
  req: Request,
  cookieName: string,
): string => {
  const header = req.header('cookie') || '';
  if (!header) {
    return '';
  }
  const cookies = parseCookieHeader(header);
  return (cookies[cookieName] || '').trim();
};

/**
 * 构建会话 Cookie
 * @param token 会话令牌
 * @param options Cookie 配置
 * @returns Set-Cookie 值
 */
export const buildSessionCookie = (
  token: string,
  options: SessionCookieConfig,
): string => {
  const parts = [
    `${options.name}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${options.sameSite === 'none' ? 'None' : options.sameSite === 'strict' ? 'Strict' : 'Lax'}`,
    `Max-Age=${Math.max(1, Math.floor(options.ttlMs / 1000))}`,
  ];
  if (options.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
};

/**
 * 构建清除会话 Cookie
 * @param options Cookie 配置
 * @returns Set-Cookie 值
 */
export const buildClearSessionCookie = (
  options: SessionCookieConfig,
): string => {
  const parts = [
    `${options.name}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (options.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
};
