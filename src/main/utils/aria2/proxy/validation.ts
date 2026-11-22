import { connect, isIP } from 'node:net';
import { hasControlCharacters } from './serializers';
import { isProxyHost, normalizeProxySettings } from './settings';
import type {
  ProxySettings,
  ProxyValidationCode,
  ProxyValidationResult,
} from './types';

/** 校验超时（毫秒） */
const VALIDATE_TIMEOUT_MS = 3000;

/** 支持的代理协议 */
const PROXY_PROTOCOLS = new Set<string>(['http', 'https', 'socks5']);

/** 绕过列表最大条目数 */
const MAX_BYPASS_ENTRIES = 64;

/**
 * 构造失败结果
 * @param code 错误码
 * @param reason 可读原因
 * @returns 校验结果
 */
const failure = (
  code: ProxyValidationCode,
  reason: string,
): ProxyValidationResult => ({ ok: false, reason, code });

/**
 * 判断主机标签是否合法
 * @param label 标签
 * @returns 是否合法
 */
const isValidHostLabel = (label: string): boolean =>
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label);

/**
 * 判断域名是否合法
 * @param value 域名
 * @returns 是否合法
 */
const isValidHostname = (value: string): boolean => {
  const host = value.endsWith('.') ? value.slice(0, -1) : value;
  if (!host || host.length > 253) {
    return false;
  }
  return host.split('.').every(isValidHostLabel);
};

/**
 * 判断单条绕过规则是否合法
 * @param entry 规则
 * @returns 是否合法
 */
const isValidBypassEntry = (entry: string): boolean => {
  const raw = entry.trim();
  if (!raw || raw.length > 253 || hasControlCharacters(raw)) {
    return false;
  }
  if (/[\s?#\\]/.test(raw)) {
    return false;
  }
  const value = raw.startsWith('.') ? raw.slice(1) : raw;
  if (!value) {
    return false;
  }
  const slash = value.indexOf('/');
  if (slash !== -1) {
    const network = value.slice(0, slash).replace(/^\[|\]$/g, '');
    const bitsText = value.slice(slash + 1);
    const family = isIP(network);
    if (family === 0 || !/^\d{1,3}$/.test(bitsText)) {
      return false;
    }
    const bits = Number(bitsText);
    return bits >= 0 && bits <= (family === 4 ? 32 : 128);
  }
  if (isIP(value.replace(/^\[|\]$/g, '')) !== 0) {
    return true;
  }
  return isValidHostname(value);
};

/**
 * 校验 no-proxy 绕过规则
 * @param bypass 绕过列表
 * @returns 校验结果
 */
export const validateBypassRules = (bypass: unknown): ProxyValidationResult => {
  if (!Array.isArray(bypass)) {
    return failure('INVALID_BYPASS', '绕过列表必须为数组');
  }
  if (bypass.length > MAX_BYPASS_ENTRIES) {
    return failure(
      'INVALID_BYPASS',
      `绕过列表最多支持 ${MAX_BYPASS_ENTRIES} 项`,
    );
  }
  for (let index = 0; index < bypass.length; index += 1) {
    const entry = typeof bypass[index] === 'string' ? bypass[index] : '';
    if (!isValidBypassEntry(entry)) {
      return failure(
        'INVALID_BYPASS',
        `绕过列表第 ${index + 1} 项不是合法的域名或 IP/CIDR：${entry}`,
      );
    }
  }
  return { ok: true, reason: '' };
};

/**
 * 校验代理配置结构
 * @param settings 代理设置
 * @returns 校验结果
 */
export const validateProxySettings = (
  settings: ProxySettings,
): ProxyValidationResult => {
  if (!settings || typeof settings !== 'object') {
    return failure('INVALID_HOST', '代理设置不是对象');
  }
  if (settings.enabled !== true) {
    return { ok: true, reason: '代理未启用', code: 'PROXY_DISABLED' };
  }
  if (!PROXY_PROTOCOLS.has(String(settings.protocol))) {
    return failure(
      'INVALID_PROTOCOL',
      `代理协议仅支持 http/https/socks5：${String(settings.protocol)}`,
    );
  }
  const host = typeof settings.host === 'string' ? settings.host.trim() : '';
  if (!host || !isProxyHost(host)) {
    return failure('INVALID_HOST', '代理主机格式无效');
  }
  const port = Number(settings.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return failure('INVALID_PORT', '代理端口必须在 1-65535 之间');
  }
  const user = typeof settings.user === 'string' ? settings.user : '';
  const password =
    typeof settings.password === 'string' ? settings.password : '';
  if (hasControlCharacters(user) || hasControlCharacters(password)) {
    return failure('INVALID_CREDENTIALS', '代理用户名或密码包含控制字符');
  }
  const bypass = validateBypassRules(settings.bypass);
  if (!bypass.ok) {
    return bypass;
  }
  const scopes = settings.scopes;
  if (
    !scopes ||
    (!scopes.download &&
      !scopes.updateApp &&
      !scopes.updateTrackers &&
      !scopes.plugins)
  ) {
    return failure('NO_SCOPES', '代理至少需要启用一个作用域');
  }
  return { ok: true, reason: '' };
};

/**
 * 校验代理端口连通性
 * @param settings 代理设置
 * @param timeoutMs 超时时间
 * @returns 校验结果
 */
export const validateProxyEndpoint = (
  settings: ProxySettings,
  timeoutMs = VALIDATE_TIMEOUT_MS,
): Promise<ProxyValidationResult> => {
  const structure = validateProxySettings(settings);
  if (!structure.ok) {
    return Promise.resolve(structure);
  }
  const normalized = normalizeProxySettings(settings);
  if (!normalized.enabled) {
    return Promise.resolve({
      ok: true,
      reason: '代理未启用',
      code: 'PROXY_DISABLED',
    });
  }
  return new Promise((resolve) => {
    const socket = connect({
      host: normalized.host,
      port: normalized.port,
    });
    let settled = false;
    const finish = (result: ProxyValidationResult) => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish({ ok: true, reason: '' }));
    socket.once('timeout', () =>
      finish({
        ok: false,
        reason: '代理端口连接超时',
        code: 'PROXY_UNAVAILABLE',
      }),
    );
    socket.once('error', (error) =>
      finish({
        ok: false,
        reason: `代理端口不可达：${error.message}`,
        code: 'PROXY_UNAVAILABLE',
      }),
    );
  });
};
