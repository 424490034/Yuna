// Web Browser 共享常量与工具函数

export const WEB_BROWSER_PARTITION = 'persist:openclaw-web-browser';
export const WEB_BROWSER_INITIAL_URL = 'about:blank';
export const WEB_BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

export enum WebBrowserAddressErrorCode {
  Empty = 'EMPTY',
  InvalidUrl = 'INVALID_URL',
  BlockedScheme = 'BLOCKED_SCHEME',
  AbsolutePath = 'ABSOLUTE_PATH',
  ReservedUrl = 'RESERVED_URL',
}

export interface WebBrowserAddressResult {
  url: string;
  error?: WebBrowserAddressErrorCode;
}

export interface WebBrowserNavigatePayload {
  tabId: string;
  url: string;
}

const SCHEME_PATTERN = /^[a-z][a-z\d+.-]*:/i;
const HOST_WITH_NUMERIC_PORT_PATTERN = /^[^/?#:\s]+:\d+(?:[/?#]|$)/;

function isAbsoluteFilesystemPath(input: string): boolean {
  return /^[\\/]/.test(input)
    || /^[a-zA-Z]:[\\/]/i.test(input)
    || /^~/.test(input);
}

function normalizeExplicitUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return WEB_BROWSER_INITIAL_URL;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    // 尝试补全 https:// 再解析
    try {
      parsed = new URL(`https://${trimmed}`);
    } catch {
      return WEB_BROWSER_INITIAL_URL;
    }
  }

  if (parsed.href === WEB_BROWSER_INITIAL_URL) {
    return WEB_BROWSER_INITIAL_URL;
  }

  return parsed.href;
}

/**
 * 解析用户输入的地址，返回标准化后的 URL 和可能的错误码
 */
export function parseWebBrowserAddress(input: string): WebBrowserAddressResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return { url: WEB_BROWSER_INITIAL_URL, error: WebBrowserAddressErrorCode.Empty };
  }
  if (isAbsoluteFilesystemPath(trimmed)) {
    return { url: trimmed, error: WebBrowserAddressErrorCode.AbsolutePath };
  }

  const hasExplicitScheme = SCHEME_PATTERN.test(trimmed)
    && !HOST_WITH_NUMERIC_PORT_PATTERN.test(trimmed);
  const url = normalizeExplicitUrl(hasExplicitScheme ? trimmed : `https://${trimmed}`);

  try {
    const parsed = new URL(url);
    if (parsed.href === WEB_BROWSER_INITIAL_URL) {
      return { url, error: WebBrowserAddressErrorCode.ReservedUrl };
    }
    const blockedSchemes = ['file:', 'chrome:', 'chrome-extension:', 'edge:', 'about:'];
    if (blockedSchemes.includes(parsed.protocol) && parsed.protocol !== 'about:') {
      return { url, error: WebBrowserAddressErrorCode.BlockedScheme };
    }
    return { url };
  } catch {
    return { url, error: WebBrowserAddressErrorCode.InvalidUrl };
  }
}

/**
 * 标准化顶层导航 URL，确保安全性
 * 返回 null 表示 URL 不可用
 */
export function normalizeWebBrowserTopLevelUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed || isAbsoluteFilesystemPath(trimmed)) return null;

  const hasExplicitScheme = SCHEME_PATTERN.test(trimmed)
    && !HOST_WITH_NUMERIC_PORT_PATTERN.test(trimmed);
  const url = normalizeExplicitUrl(hasExplicitScheme ? trimmed : `https://${trimmed}`);

  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'about:' || parsed.href === WEB_BROWSER_INITIAL_URL) return null;
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * 检查是否可以在外部浏览器中打开
 */
export function canOpenWebBrowserExternally(input: string): boolean {
  return normalizeWebBrowserTopLevelUrl(input) !== null;
}

/**
 * 校验并标准化本地 HTML 文件 URL。
 * 仅允许形如 file:///<path>.html 或 file:///<path>.htm 的本地文件 URL，
 * 禁止携带 hostname、credentials、query、hash。
 * 返回 null 表示 URL 不可用。
 */
export function normalizeWebBrowserHtmlFileUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed.startsWith('file:///')) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (
    parsed.protocol !== 'file:'
    || parsed.hostname !== ''
    || parsed.username !== ''
    || parsed.password !== ''
    || parsed.search !== ''
    || parsed.hash !== ''
    || !/\.html?$/i.test(parsed.href)
  ) {
    return null;
  }

  return parsed.href;
}