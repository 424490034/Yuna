// WebSocket 升级请求的子协议、来源、主机与 nonce 校验

import type { IncomingMessage } from 'node:http';
import { fromBase64Url } from '../../shared/secureBridge';
import { isLoopbackHost, normalizeExtensionOrigin } from '../config';
import type { ServerConfig } from '../core/types';
import type { BridgeBrowser } from './frames';
import { BRIDGE_SUBPROTOCOL, NONCE_BYTES } from './protocol';
import type { NonceService } from './nonceService';

/** 桥接路由类型 */
export type BridgeRoute = 'pair' | 'v1';

/** 准入结果 */
export type BridgeAdmissionResult =
  | {
      ok: true;
      route: BridgeRoute;
      browser: BridgeBrowser;
      origin: string;
      extensionId: string;
      pairNonce?: string;
    }
  | { ok: false; status: number; reason: string };

/** 读取单值请求头 */
const readHeader = (value: string | string[] | undefined): string | null => {
  if (typeof value === 'string' && value.trim() !== '') {
    return value.trim();
  }
  return null;
};

/** 判断客户端是否提供桥子协议 */
const offersSubprotocol = (value: string | string[] | undefined): boolean => {
  const headers = Array.isArray(value) ? value : value ? [value] : [];
  return headers.some((header) =>
    header
      .split(',')
      .map((item) => item.trim())
      .includes(BRIDGE_SUBPROTOCOL),
  );
};

/** 解析扩展来源并返回浏览器类型 */
const parseExtensionOrigin = (
  value: string,
): { browser: BridgeBrowser; origin: string; extensionId: string } | null => {
  // 复用统一归一化逻辑，非法扩展标识直接拒绝
  const origin = normalizeExtensionOrigin(value);
  if (origin === null) {
    return null;
  }
  return {
    browser: origin.startsWith('chrome-extension://') ? 'chromium' : 'firefox',
    origin,
    extensionId: new URL(origin).hostname,
  };
};

/** 判断 Host 是否为回环地址 */
const isLoopbackAuthority = (host: string): boolean => {
  let parsed: URL;
  try {
    parsed = new URL(`http://${host}/`);
  } catch {
    return false;
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  return isLoopbackHost(hostname);
};

/** 判断 Host 是否匹配配置的公开地址 */
const matchesPublicAuthority = (config: ServerConfig, host: string): boolean => {
  if (!config.remoteExtensionPublicUrl) {
    return false;
  }
  try {
    return new URL(config.remoteExtensionPublicUrl).host === host;
  } catch {
    return false;
  }
};

/** 校验配对 nonce 查询参数 */
const readPairNonce = (
  query: string | null,
  nonceService: NonceService,
): string | null => {
  if (query === null) {
    return null;
  }
  const match = /^nonce=([A-Za-z0-9_-]+)$/.exec(query);
  if (!match) {
    return null;
  }
  const nonce = match[1];
  try {
    if (fromBase64Url(nonce).length !== NONCE_BYTES) {
      return null;
    }
  } catch {
    return null;
  }
  return nonceService.consume(nonce) ? nonce : null;
};

/**
 * 评估 WebSocket 升级请求
 * @param req 升级请求
 * @param config 服务配置
 * @param nonceService nonce 服务
 * @returns 准入结论
 */
export const evaluateBridgeUpgrade = (
  req: IncomingMessage,
  config: ServerConfig,
  nonceService: NonceService,
): BridgeAdmissionResult => {
  if (!config.remoteExtensionEnabled) {
    return { ok: false, status: 404, reason: 'feature-closed' };
  }
  const rawTarget = req.url ?? '';
  const queryIndex = rawTarget.indexOf('?');
  const path = queryIndex === -1 ? rawTarget : rawTarget.slice(0, queryIndex);
  const query = queryIndex === -1 ? null : rawTarget.slice(queryIndex + 1);
  if (path !== '/bridge/pair' && path !== '/bridge/v1') {
    return { ok: false, status: 404, reason: 'unknown-route' };
  }
  if (!offersSubprotocol(req.headers['sec-websocket-protocol'])) {
    return { ok: false, status: 400, reason: 'missing-subprotocol' };
  }
  const originHeader = readHeader(req.headers.origin);
  const origin = originHeader === null ? null : parseExtensionOrigin(originHeader);
  if (origin === null) {
    return { ok: false, status: 403, reason: 'invalid-origin' };
  }
  // 非空白名单时只放行精确匹配的来源
  const allowedOrigins = config.remoteExtensionAllowedOrigins ?? [];
  if (allowedOrigins.length > 0 && !allowedOrigins.includes(origin.origin)) {
    return { ok: false, status: 403, reason: 'origin-not-allowed' };
  }
  const host = readHeader(req.headers.host);
  if (host === null) {
    return { ok: false, status: 403, reason: 'missing-host' };
  }
  if (!isLoopbackAuthority(host) && !matchesPublicAuthority(config, host)) {
    return { ok: false, status: 403, reason: 'host-mismatch' };
  }
  if (path === '/bridge/v1') {
    if (query !== null) {
      return { ok: false, status: 400, reason: 'query-not-allowed' };
    }
    return {
      ok: true,
      route: 'v1',
      browser: origin.browser,
      origin: origin.origin,
      extensionId: origin.extensionId,
    };
  }
  const pairNonce = readPairNonce(query, nonceService);
  if (pairNonce === null) {
    return { ok: false, status: 401, reason: 'invalid-nonce' };
  }
  return {
    ok: true,
    route: 'pair',
    browser: origin.browser,
    origin: origin.origin,
    extensionId: origin.extensionId,
    pairNonce,
  };
};
