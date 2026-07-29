// Web Browser 共享常量与工具函数

export const WEB_BROWSER_PARTITION = 'persist:openclaw-web-browser';
export const WEB_BROWSER_INITIAL_URL = 'about:blank';
export const WEB_BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

export enum WebBrowserAddressErrorCode {
  InvalidUrl = 'INVALID_URL',
  BlockedScheme = 'BLOCKED_SCHEME',
  AbsolutePath = 'ABSOLUTE_PATH',
}

export interface WebBrowserAddressResult {
  url: string;
  error?: WebBrowserAddressErrorCode;
}

export interface WebBrowserNavigatePayload {
  tabId: string;
  url: string;
}

function isAbsoluteFilesystemPath(input: string): boolean {
  // Windows: C:\... 或 /... (Unix)
  return /^[a-zA-Z]:[\\/]/.test(input) || input.startsWith('/');
}

function normalizeExplicitUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return WEB_BROWSER_INITIAL_URL;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  // 包含 . 但没有空格，推测为域名
  if (trimmed.includes('.') && !trimmed.includes(' ')) return `https://${trimmed}`;
  return `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`;
}

/**
 * 解析用户输入的地址，返回标准化后的 URL 和可能的错误码
 */
export function parseWebBrowserAddress(input: string): WebBrowserAddressResult {
  const trimmed = input.trim();
  if (!trimmed) return { url: WEB_BROWSER_INITIAL_URL };
  if (isAbsoluteFilesystemPath(trimmed)) {
    return { url: trimmed, error: WebBrowserAddressErrorCode.AbsolutePath };
  }
  const url = normalizeExplicitUrl(trimmed);
  try {
    const parsed = new URL(url);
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
 */
export function normalizeWebBrowserTopLevelUrl(input: string): string {
  const trimmed = input.trim().toLowerCase();
  if (trimmed === 'about:blank') return 'about:blank';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('localhost') || /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/.test(trimmed)) {
    return `http://${trimmed}`;
  }
  if (trimmed.includes('.') && !trimmed.includes(' ')) return `https://${trimmed}`;
  return `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`;
}

/**
 * 检查是否可以在外部浏览器中打开
 */
export function canOpenWebBrowserExternally(input: string): boolean {
  try {
    const parsed = new URL(input);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}