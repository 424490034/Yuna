import { v4 as uuidv4 } from 'uuid';

import type { ComposerDraftToken } from './types';

// info Composer 链接信息
export interface ComposerLink {
  // info 完整 URL
  url: string;
  // info 主机名（不含 www 前缀）
  hostname: string;
  // info 显示标签（主机名 + 路径）
  label: string;
}

// info 生成安全的随机 ID
function createComposerSecureRandomId(prefix: string): string {
  return `${prefix}-${uuidv4()}`;
}

// info 解析 URL 字符串为 ComposerLink
export function parseComposerLink(value: string | undefined): ComposerLink | null {
  const url = value?.trim();
  if (!url || /\s/.test(url)) return null;

  try {
    const parsed = new URL(url);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) return null;
    const hostname = parsed.hostname.replace(/^www\./, '');
    const pathname = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');

    return {
      url,
      hostname: parsed.hostname,
      label: `${hostname}${pathname}`,
    };
  } catch {
    return null;
  }
}

// info 根据 URL 创建 Composer 链接 Token
export function createComposerLinkToken(value: string): ComposerDraftToken | null {
  const link = parseComposerLink(value);
  if (!link) return null;

  return {
    id: createComposerSecureRandomId('link-token'),
    kind: 'link',
    label: link.label,
    promptText: link.url,
  };
}