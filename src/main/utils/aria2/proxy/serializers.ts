import type { ProxySettings } from './types';

/** aria2 代理选项 */
export interface Aria2ProxyOptions {
  /** 全局代理地址 */
  allProxy: string;
  /** 绕过列表 */
  noProxy: string;
}

/** Electron 代理配置 */
export interface ElectronProxyConfig {
  /** 代理规则 */
  proxyRules: string;
  /** 绕过规则 */
  proxyBypassRules: string;
}

/**
 * 判断字符是否包含控制字符
 * @param value 文本
 * @returns 是否包含控制字符
 */
export const hasControlCharacters = (value: string): boolean => {
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint <= 0x1f || codePoint === 0x7f) {
      return true;
    }
  }
  return false;
};

/**
 * 判断代理字段是否安全
 * @param settings 代理设置
 * @returns 是否安全
 */
const hasUnsafeControls = (settings: ProxySettings): boolean =>
  [settings.host, settings.user, settings.password, ...settings.bypass].some(
    hasControlCharacters,
  );

/**
 * 判断代理是否具备可用地址
 * @param settings 代理设置
 * @returns 是否可用
 */
export const isProxyUsable = (settings: ProxySettings): boolean =>
  settings.enabled &&
  settings.host.length > 0 &&
  settings.port > 0 &&
  settings.port <= 65535;

/**
 * 构造代理 URL
 * @param settings 代理设置
 * @returns 代理 URL
 */
export const proxyToUrl = (settings: ProxySettings): string => {
  if (hasUnsafeControls(settings)) {
    throw new TypeError('代理字段包含控制字符');
  }
  const auth = settings.user
    ? `${encodeURIComponent(settings.user)}:${encodeURIComponent(settings.password)}@`
    : '';
  const host =
    settings.host.includes(':') && !settings.host.startsWith('[')
      ? `[${settings.host}]`
      : settings.host;
  return `${settings.protocol}://${auth}${host}:${settings.port}`;
};

/**
 * 构造 aria2 下载代理选项
 * @param settings 代理设置
 * @returns 代理选项，不可用时返回 null
 */
export const proxyToAria2Options = (
  settings: ProxySettings,
): Aria2ProxyOptions | null => {
  if (!isProxyUsable(settings) || !settings.scopes.download) {
    return null;
  }
  if (hasUnsafeControls(settings) || settings.protocol === 'socks5') {
    return null;
  }
  return {
    allProxy: proxyToUrl(settings),
    noProxy: settings.bypass.join(','),
  };
};

/**
 * 构造 Electron 代理配置
 * @param settings 代理设置
 * @returns Electron 配置，不可用时返回 null
 */
export const proxyToElectronConfig = (
  settings: ProxySettings,
): ElectronProxyConfig | null => {
  if (!isProxyUsable(settings) || !settings.scopes.updateApp) {
    return null;
  }
  if (hasUnsafeControls(settings)) {
    return null;
  }
  const url = proxyToUrl(settings);
  return {
    proxyRules:
      settings.protocol === 'socks5' ? `socks5=${url}` : url,
    proxyBypassRules: settings.bypass.join(','),
  };
};

/**
 * 构造 Tracker 抓取代理 URL
 * @param settings 代理设置
 * @returns 代理 URL，不可用时返回 null
 */
export const proxyToFetchUrl = (settings: ProxySettings): string | null => {
  if (!isProxyUsable(settings) || !settings.scopes.updateTrackers) {
    return null;
  }
  if (hasUnsafeControls(settings)) {
    return null;
  }
  return proxyToUrl(settings);
};

/**
 * 构造下载请求代理 URL
 * @param settings 代理设置
 * @returns 代理 URL，不可用时返回 null
 */
export const proxyToDownloadRequestUrl = (
  settings: ProxySettings,
): string | null => {
  if (!isProxyUsable(settings) || !settings.scopes.download) {
    return null;
  }
  if (hasUnsafeControls(settings)) {
    return null;
  }
  return proxyToUrl(settings);
};
