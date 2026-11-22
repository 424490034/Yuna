import type SystemProxyDetector from '../core/SystemProxyDetector';
import type {
  ProxyProtocol,
  SystemProxyResolution,
  SystemProxyResult,
} from './types';

/** 代理环境变量键 */
/** 本机地址默认直连，避免系统代理把 127.0.0.1/localhost 下载转发到外部代理 */
const DEFAULT_LOCAL_BYPASS = ['localhost', '127.0.0.1', '::1'] as const;

/**
 * 合并本机直连地址与用户/系统 bypass。
 * @param bypass 原始 bypass 列表
 * @returns 去重后的 bypass 列表
 */
const mergeLocalBypass = (bypass: string[] | undefined): string[] => {
  const merged = new Set<string>(DEFAULT_LOCAL_BYPASS);
  for (const entry of bypass ?? []) {
    merged.add(entry);
  }
  return [...merged];
};

const PROXY_ENVIRONMENT_KEYS = [
  'HTTPS_PROXY',
  'https_proxy',
  'HTTP_PROXY',
  'http_proxy',
  'ALL_PROXY',
  'all_proxy',
] as const;

/**
 * 解码 URL 凭据
 * @param value 原始值
 * @returns 解码值
 */
const decodeCredential = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/**
 * 解析 Electron 代理链
 * @param value Electron 返回的代理字符串
 * @returns 系统代理结果
 */
export const parseElectronProxyChain = (
  value: string,
): SystemProxyResult | null => {
  if (!value) {
    return null;
  }
  for (const entry of value.split(';').map((item) => item.trim())) {
    if (!entry || entry === 'DIRECT') {
      continue;
    }
    const [type, hostPort] = entry.split(/\s+/);
    if (!hostPort) {
      continue;
    }
    const separator = hostPort.lastIndexOf(':');
    if (separator <= 0) {
      continue;
    }
    const host = hostPort.slice(0, separator).replace(/^\[|\]$/g, '');
    const port = Number.parseInt(hostPort.slice(separator + 1), 10);
    if (!host || !Number.isFinite(port) || port <= 0) {
      continue;
    }
    const protocol: ProxyProtocol | null =
      type === 'PROXY' || type === 'HTTP'
        ? 'http'
        : type === 'HTTPS'
          ? 'https'
          : type === 'SOCKS5' || type === 'SOCKS'
            ? 'socks5'
            : null;
    if (!protocol) {
      continue;
    }
    return { protocol, host, port };
  }
  return null;
};

/**
 * 解析代理环境变量
 * @param environment 环境变量
 * @returns 系统代理结果
 */
export const parseProxyEnvironment = (
  environment: Readonly<Record<string, string | undefined>>,
): SystemProxyResult | null => {
  const raw = PROXY_ENVIRONMENT_KEYS.map((key) =>
    environment[key]?.trim(),
  ).find((value): value is string => Boolean(value));
  if (!raw) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(raw.includes('://') ? raw : `http://${raw}`);
  } catch {
    return null;
  }
  const protocol: ProxyProtocol | null =
    url.protocol === 'http:'
      ? 'http'
      : url.protocol === 'https:'
        ? 'https'
        : ['socks:', 'socks5:', 'socks5h:'].includes(url.protocol)
          ? 'socks5'
          : null;
  if (!protocol || !url.hostname) {
    return null;
  }
  const defaultPort =
    protocol === 'http' ? 80 : protocol === 'https' ? 443 : 1080;
  const port = url.port ? Number.parseInt(url.port, 10) : defaultPort;
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    return null;
  }
  const bypass = (environment.NO_PROXY ?? environment.no_proxy ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .slice(0, 64);
  const user = decodeCredential(url.username);
  const password = decodeCredential(url.password);
  return {
    protocol,
    host: url.hostname,
    port,
    ...(user ? { user } : {}),
    ...(password ? { password } : {}),
    bypass: mergeLocalBypass(bypass),
  };
};

/**
 * 将代理 URL 解析为系统代理结果
 * @param proxyUrl 代理 URL
 * @returns 系统代理结果
 */
export const parseSystemProxyUrl = (
  proxyUrl: string,
): SystemProxyResult | null => {
  try {
    const url = new URL(proxyUrl);
    const protocol: ProxyProtocol | null =
      url.protocol === 'http:'
        ? 'http'
        : url.protocol === 'https:'
          ? 'https'
          : ['socks:', 'socks5:', 'socks5h:'].includes(url.protocol)
            ? 'socks5'
            : null;
    if (!protocol || !url.hostname) {
      return null;
    }
    const port = url.port
      ? Number.parseInt(url.port, 10)
      : protocol === 'http'
        ? 80
        : protocol === 'https'
          ? 443
          : 1080;
    return {
      protocol,
      host: url.hostname,
      port,
      ...(url.username
        ? { user: decodeCredential(url.username) }
        : {}),
      ...(url.password
        ? { password: decodeCredential(url.password) }
        : {}),
    };
  } catch {
    return null;
  }
};

/** PAC 能力边界说明 */
const PAC_BOUNDARY =
  'aria2 无法直接读取 PAC；仅支持系统或 Electron 解析出的固定代理，未解析时回退直连';

/**
 * 解析系统代理并给出降级原因
 * @param detector 代理检测器
 * @param environment 环境变量
 * @returns 解析结果与来源
 */
export const resolveSystemProxy = async (
  detector: SystemProxyDetector,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<SystemProxyResolution> => {
  const detected = await detector.detect();
  const parsed = detected ? parseSystemProxyUrl(detected.proxyUrl) : null;
  if (parsed) {
    return { result: parsed, source: 'system', reason: '' };
  }
  const fromEnvironment = parseProxyEnvironment(environment);
  if (fromEnvironment) {
    return {
      result: fromEnvironment,
      source: 'environment',
      reason: detected ? `系统代理或 PAC 无法解析；已回退环境变量代理。${PAC_BOUNDARY}` : '',
    };
  }
  return {
    result: null,
    source: 'none',
    reason: detected
      ? `系统代理或 PAC 无法解析为可用代理；已回退直连。${PAC_BOUNDARY}`
      : `未检测到可用的系统代理或 PAC；已保持直连。${PAC_BOUNDARY}`,
  };
};

/**
 * 导入系统代理
 * @param detector 代理检测器
 * @param environment 环境变量
 * @returns 系统代理结果
 */
export const importSystemProxy = async (
  detector: SystemProxyDetector,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<SystemProxyResult | null> => {
  const resolution = await resolveSystemProxy(detector, environment);
  const result = resolution.result;
  if (!result) {
    return null;
  }
  return { ...result, bypass: mergeLocalBypass(result.bypass) };
};
