/**
 * markitRenderCore — Markdown 到 HTML 的安全渲染核心
 *
 * 使用 marked 完成 Markdown 解析，默认转义原始 HTML，
 * 仅放行安全链接与图片协议，并对输入与输出字节数设置上限。
 */

import { Marked, Renderer } from 'marked';
import type { Tokens } from 'marked';

/** 默认最大输入字节 */
export const MARKIT_RENDER_DEFAULT_MAX_INPUT_BYTES = 2_000_000;

/** 默认最大输出字节 */
export const MARKIT_RENDER_DEFAULT_MAX_OUTPUT_BYTES = 2_000_000;

/** 原始 HTML 处理方式 */
export type MarkitRawHtmlMode = 'escape' | 'strip';

/** 渲染结果代码 */
export type MarkitRenderCode = 'ok' | 'input_too_large' | 'output_truncated' | 'render_failed';

/** 渲染选项 */
export interface MarkitRenderOptions {
  /** 输入字节上限 */
  maxInputBytes?: number;
  /** 输出字节上限 */
  maxOutputBytes?: number;
  /** 原始 HTML 处理方式 */
  rawHtmlMode?: MarkitRawHtmlMode;
}

/** 渲染结果 */
export interface MarkitRenderResult {
  /** 是否完成渲染 */
  ok: boolean;
  /** 结果代码 */
  code: MarkitRenderCode;
  /** 渲染后的 HTML */
  html: string;
  /** 是否因输出上限被截断 */
  truncated: boolean;
  /** 输入字节数 */
  inputBytes: number;
  /** 输出字节数 */
  outputBytes: number;
  /** 失败原因 */
  error: string | null;
}

/** 安全链接协议 */
const SAFE_LINK_PROTOCOLS: ReadonlySet<string> = new Set(['http', 'https', 'mailto']);

/** 安全图片协议 */
const SAFE_IMAGE_PROTOCOLS: ReadonlySet<string> = new Set(['http', 'https']);

/** marked 实例：关闭异步与换行扩展以保证输出确定 */
const markitMarked = new Marked({ gfm: true, breaks: false, pedantic: false });

/** 转义 HTML 特殊字符 */
export function escapeMarkitHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 判断文本是否含控制字符 */
function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

/** 读取 URL 协议名 */
function readProtocol(value: string): string | null {
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(value);
  return match ? match[1].toLowerCase() : null;
}

/** 净化 URL，拒绝危险协议与实体绕过 */
function sanitizeUrl(raw: string, protocols: ReadonlySet<string>): string | null {
  const trimmed = raw.trim();
  if (!trimmed || hasControlCharacter(trimmed)) {
    return null;
  }
  const compact = trimmed.replace(/[\s\\]+/g, '');
  if (compact.includes('&#')) {
    return null;
  }
  const protocol = readProtocol(compact);
  if (protocol && !protocols.has(protocol)) {
    return null;
  }
  return trimmed;
}

/** 安全渲染器：转义原始 HTML 并净化链接与图片 */
class SafeMarkitRenderer extends Renderer {
  /** 原始 HTML 处理方式 */
  private readonly rawHtmlMode: MarkitRawHtmlMode;

  /** 创建安全渲染器 */
  constructor(rawHtmlMode: MarkitRawHtmlMode) {
    super();
    this.rawHtmlMode = rawHtmlMode;
  }

  /** 处理原始 HTML */
  override html({ text }: Tokens.HTML | Tokens.Tag): string {
    if (this.rawHtmlMode === 'strip') {
      return escapeMarkitHtml(text.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ''));
    }
    return escapeMarkitHtml(text);
  }

  /** 处理链接 */
  override link({ href, title, tokens }: Tokens.Link): string {
    const text = this.parser.parseInline(tokens);
    const safeHref = sanitizeUrl(href, SAFE_LINK_PROTOCOLS);
    if (safeHref === null) {
      return text;
    }
    const titleAttribute = title ? ` title="${escapeMarkitHtml(title)}"` : '';
    return `<a href="${escapeMarkitHtml(safeHref)}"${titleAttribute}>${text}</a>`;
  }

  /** 处理图片 */
  override image({ href, title, text }: Tokens.Image): string {
    const alt = escapeMarkitHtml(text);
    const safeHref = sanitizeUrl(href, SAFE_IMAGE_PROTOCOLS);
    if (safeHref === null) {
      return alt;
    }
    const titleAttribute = title ? ` title="${escapeMarkitHtml(title)}"` : '';
    return `<img src="${escapeMarkitHtml(safeHref)}" alt="${alt}"${titleAttribute}>`;
  }
}

/** 归一化上限，非法值回退默认值 */
function normalizeLimit(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.floor(value);
}

/** 按字节截断 UTF-8 文本且不拆分字符 */
function truncateUtf8(value: string, maxBytes: number): string {
  const buffer = Buffer.from(value, 'utf8');
  if (buffer.length <= maxBytes) {
    return value;
  }
  let end = maxBytes;
  while (end > 0 && (buffer[end] & 0xc0) === 0x80) {
    end -= 1;
  }
  return buffer.subarray(0, end).toString('utf8');
}

/** 渲染 Markdown 为安全 HTML */
export function renderMarkitToHtml(
  markdown: string,
  options?: MarkitRenderOptions,
): MarkitRenderResult {
  const source = markdown.replace(/\r\n?/g, '\n');
  const inputBytes = Buffer.byteLength(source, 'utf8');
  const maxInputBytes = normalizeLimit(options?.maxInputBytes, MARKIT_RENDER_DEFAULT_MAX_INPUT_BYTES);
  if (inputBytes > maxInputBytes) {
    return {
      ok: false,
      code: 'input_too_large',
      html: '',
      truncated: false,
      inputBytes,
      outputBytes: 0,
      error: `输入超过上限（${inputBytes} > ${maxInputBytes} 字节）`,
    };
  }

  const maxOutputBytes = normalizeLimit(
    options?.maxOutputBytes,
    MARKIT_RENDER_DEFAULT_MAX_OUTPUT_BYTES,
  );
  const rawHtmlMode: MarkitRawHtmlMode = options?.rawHtmlMode === 'strip' ? 'strip' : 'escape';

  try {
    const renderer = new SafeMarkitRenderer(rawHtmlMode);
    const html = markitMarked.parse(source, { renderer, async: false });
    const outputBytes = Buffer.byteLength(html, 'utf8');
    if (outputBytes > maxOutputBytes) {
      const truncated = truncateUtf8(html, maxOutputBytes);
      return {
        ok: true,
        code: 'output_truncated',
        html: truncated,
        truncated: true,
        inputBytes,
        outputBytes: Buffer.byteLength(truncated, 'utf8'),
        error: null,
      };
    }
    return {
      ok: true,
      code: 'ok',
      html,
      truncated: false,
      inputBytes,
      outputBytes,
      error: null,
    };
  } catch (error) {
    return {
      ok: false,
      code: 'render_failed',
      html: '',
      truncated: false,
      inputBytes,
      outputBytes: 0,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
