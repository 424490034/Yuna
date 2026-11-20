/**
 * 会话 HTML 回读校验
 *
 * 口径：
 * - 校验导出文件是自包含单文件：无脚本、无外链样式与外部资源；
 * - 目录中的锚点必须能在正文找到，正文锚点不得重复；
 * - 体积上限与导出侧一致，超限视为不可交付。
 */

import { utf8ByteLength } from './htmlEscapeCore';
import { HTML_MAX_BYTES } from './htmlSessionCore';

/** 校验选项 */
export interface HtmlVerifyOptions {
  /** 体积上限（缺省 2 MiB） */
  maxBytes?: number;
}

/** 校验结论 */
export interface HtmlVerifyReport {
  /** 是否通过 */
  ok: boolean;
  /** 错误说明 */
  errors: string[];
  /** 正文锚点 id */
  anchors: string[];
  /** 目录链接目标 */
  tocLinks: string[];
  /** 外部资源地址 */
  externalResources: string[];
  /** 字节数 */
  bytes: number;
  /** 是否包含内容安全策略 */
  hasCsp: boolean;
}

/** 提取所有匹配文本 */
function matchAll(text: string, pattern: RegExp): string[] {
  const values: string[] = [];
  for (const match of text.matchAll(pattern)) {
    const value = match[1] ?? '';
    if (value.length > 0) {
      values.push(value);
    }
  }
  return values;
}

/** 判定链接是否为外部资源 */
function isExternalUrl(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.startsWith('#') || trimmed.startsWith('data:')) {
    return false;
  }
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(trimmed);
}

/**
 * 校验会话 HTML
 *
 * @param html HTML 文本
 * @param options 校验选项
 * @returns 校验结论
 */
export function verifySessionHtml(html: string, options: HtmlVerifyOptions = {}): HtmlVerifyReport {
  const errors: string[] = [];
  const bytes = utf8ByteLength(html);
  const maxBytes = options.maxBytes ?? HTML_MAX_BYTES;
  const anchors = matchAll(html, /\sid="([^"]+)"/g);
  const tocLinks = matchAll(html, /href="#([^"]+)"/g).filter((value) => value.startsWith('msg-'));
  const anchorSet = new Set(anchors);
  const externalResources = [
    ...matchAll(html, /\ssrc="([^"]+)"/gi),
    ...matchAll(html, /\shref="([^"]+)"/gi),
  ].filter(isExternalUrl);

  if (!/^<!DOCTYPE html>/i.test(html.trimStart())) {
    errors.push('缺少 HTML 文档类型声明');
  }
  if (!html.includes('Content-Security-Policy')) {
    errors.push('缺少内容安全策略');
  }
  if (/<script\b/i.test(html)) {
    errors.push('不允许出现脚本标签');
  }
  if (/<link\b/i.test(html)) {
    errors.push('不允许出现外部样式链接');
  }
  if (/@import\b/i.test(html) || /url\(/i.test(html)) {
    errors.push('不允许出现外部样式资源');
  }
  if (/\son[a-z]+\s*=/i.test(html)) {
    errors.push('不允许出现内联事件处理器');
  }
  if (externalResources.length > 0) {
    errors.push(`不允许出现外部资源：${externalResources.join(', ')}`);
  }
  const duplicate = anchors.find((anchor, index) => anchors.indexOf(anchor) !== index);
  if (duplicate) {
    errors.push(`正文锚点重复：${duplicate}`);
  }
  for (const link of tocLinks) {
    if (!anchorSet.has(link)) {
      errors.push(`目录链接找不到锚点：#${link}`);
    }
  }
  if (bytes > maxBytes) {
    errors.push(`导出体积 ${bytes} 字节超过上限 ${maxBytes} 字节`);
  }

  return {
    ok: errors.length === 0,
    errors,
    anchors,
    tocLinks,
    externalResources,
    bytes,
    hasCsp: html.includes('Content-Security-Policy'),
  };
}
