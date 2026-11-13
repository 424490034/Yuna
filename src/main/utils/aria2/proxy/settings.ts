import type { ProxyProtocol, ProxyScopes, ProxySettings } from './types';
import { hasControlCharacters } from './serializers';

/** 代理作用域标识 */
export const PROXY_SCOPE_IDS = [
  'download',
  'updateTrackers',
  'updateApp',
  'plugins',
] as const;

/** 代理作用域标识类型 */
export type ProxyScopeId = (typeof PROXY_SCOPE_IDS)[number];

/** 旧版代理作用域映射 */
const LEGACY_SCOPE_MAP: Record<string, ProxyScopeId> = {
  download: 'download',
  'update-app': 'updateApp',
  'update-trackers': 'updateTrackers',
  plugins: 'plugins',
};

/** 默认代理设置 */
export const DEFAULT_PROXY_SETTINGS: ProxySettings = {
  enabled: false,
  protocol: 'http',
  host: '',
  port: 8080,
  user: '',
  password: '',
  bypass: [],
  scopes: {
    download: false,
    updateApp: false,
    updateTrackers: false,
    plugins: false,
  },
};

/**
 * 判断主机字符串是否合法
 * @param host 主机
 * @returns 是否合法
 */
export const isProxyHost = (host: string): boolean => {
  if (!host || /[\s\\/?#@]/.test(host)) {
    return false;
  }
  if (host.startsWith('[') && !host.endsWith(']')) {
    return false;
  }
  try {
    const authority =
      host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
    const url = new URL(`http://${authority}`);
    return url.hostname.length > 0 && !url.port && url.pathname === '/';
  } catch {
    return false;
  }
};

/**
 * 归一化协议
 * @param value 原始值
 * @returns 协议
 */
const normalizeProtocol = (value: unknown): ProxyProtocol =>
  value === 'https' || value === 'socks5' ? value : 'http';

/**
 * 归一化端口
 * @param value 原始值
 * @returns 端口
 */
const normalizePort = (value: unknown): number => {
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : 8080;
};

/**
 * 归一化绕过列表
 * @param value 原始值
 * @returns 绕过列表
 */
const normalizeBypass = (value: unknown): string[] => {
  const source = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/[\n,;]/)
      : [];
  return source
    .map((item) => String(item).trim())
    .filter((item) => item.length > 0 && item.length <= 253)
    .filter((item) => !hasControlCharacters(item))
    .slice(0, 64);
};

/**
 * 归一化作用域
 * @param raw 原始作用域
 * @param legacyScope 旧版作用域列表
 * @returns 作用域
 */
const normalizeScopes = (
  raw: unknown,
  legacyScope?: unknown,
): ProxyScopes => {
  const input =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  if (!input) {
    const scopes: ProxyScopes = {
      download: false,
      updateApp: false,
      updateTrackers: false,
      plugins: false,
    };
    if (Array.isArray(legacyScope)) {
      legacyScope.forEach((item) => {
        const mapped = LEGACY_SCOPE_MAP[String(item)];
        if (mapped) {
          scopes[mapped] = true;
        }
      });
    }
    // 旧版没有插件作用域，沿用下载作用域语义
    scopes.plugins = scopes.download;
    return scopes;
  }
  return {
    download: input.download === true,
    updateApp: input.updateApp === true,
    updateTrackers: input.updateTrackers === true,
    plugins:
      input.plugins === true
        ? true
        : input.plugins === undefined && input.download === true,
  };
};

/**
 * 从旧版代理配置迁移
 * @param raw 旧版配置
 * @returns 代理设置
 */
export const migrateLegacyProxySettings = (
  raw: Record<string, unknown>,
): ProxySettings => {
  const server = String(raw.server ?? '').trim();
  let protocol: ProxyProtocol = 'http';
  let host = '';
  let port = 8080;
  let user = '';
  let password = '';
  if (server) {
    try {
      const url = new URL(
        /^[a-z][a-z\d+.-]*:\/\//i.test(server) ? server : `http://${server}`,
      );
      protocol = normalizeProtocol(url.protocol.replace(':', ''));
      host = url.hostname;
      port = normalizePort(url.port || (protocol === 'https' ? 443 : 8080));
      user = decodeURIComponent(url.username);
      password = decodeURIComponent(url.password);
    } catch {
      host = '';
    }
  }
  return {
    enabled: raw.enable === true,
    protocol,
    host: isProxyHost(host) ? host : '',
    port,
    user,
    password,
    bypass: normalizeBypass(raw.bypass),
    scopes: normalizeScopes(undefined, raw.scope),
  };
};

/**
 * 归一化代理设置
 * @param raw 原始设置
 * @returns 代理设置
 */
export const normalizeProxySettings = (raw: unknown): ProxySettings => {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PROXY_SETTINGS, scopes: { ...DEFAULT_PROXY_SETTINGS.scopes } };
  }
  const input = raw as Record<string, unknown>;
  if (
    typeof input.enabled !== 'boolean' &&
    typeof input.enable === 'boolean'
  ) {
    return migrateLegacyProxySettings(input);
  }
  const host = String(input.host ?? '').trim();
  return {
    enabled: input.enabled === true,
    protocol: normalizeProtocol(input.protocol),
    host: isProxyHost(host) ? host : '',
    port: normalizePort(input.port),
    user: String(input.user ?? '').slice(0, 256),
    password: String(input.password ?? '').slice(0, 256),
    bypass: normalizeBypass(input.bypass),
    scopes: normalizeScopes(input.scopes),
  };
};

/**
 * 判断代理设置是否需要持久化迁移
 * @param raw 原始设置
 * @returns 是否需要迁移
 */
export const needsProxyMigration = (raw: unknown): boolean => {
  if (!raw || typeof raw !== 'object') {
    return true;
  }
  const input = raw as Record<string, unknown>;
  return typeof input.enabled !== 'boolean' || !input.scopes;
};
