/**
 * contextNotesInjectCore — 当前上下文段笔记自动注入块渲染（纯函数）
 *
 * 口径：
 * - 仅当前上下文段存在非空笔记且未被既有前缀包含时注入，避免重复；
 * - 笔记正文按 UTF-8 字节上限截断并标注，防止撑爆稳定前缀；
 * - 注入块只随笔记正文变化，笔记不变时每轮同字节，保护 provider 前缀缓存；
 * - reset 后当前段无笔记、清空后正文为空，均不注入；归档段笔记不自动注入。
 */
import { readContextNotes } from './contextNotesCore';
import type { SessionEntry } from './sessionEntriesCore';

/** 自动注入正文默认 UTF-8 字节上限（低于笔记存储上限，留出块头与截断标注余量） */
export const DEFAULT_CONTEXT_NOTES_INJECT_BYTES = 8 * 1024;

/** 自动注入块头 */
export const CONTEXT_NOTES_INJECT_HEADER =
  '【当前上下文笔记（自动注入，可用 context_notes 覆盖或清空）】';

/** 注入块渲染选项 */
export interface ContextNotesInjectBlockOptions {
  /** 当前上下文段笔记正文（空串/空白视为无笔记） */
  text: string | null | undefined;
  /** 既有前缀文本源（已包含同一笔记正文时跳过注入，避免重复） */
  existingPrefixSources?: readonly (string | null | undefined)[];
  /** 注入正文 UTF-8 字节上限（缺省 8 KiB） */
  maxBytes?: number;
}

/** 从会话条目读取当前段笔记并渲染注入块 */
export interface ContextNotesInjectFromEntriesOptions {
  /** 当前线程会话条目 */
  entries: readonly SessionEntry[];
  /** 既有前缀文本源（已包含同一笔记正文时跳过注入，避免重复） */
  existingPrefixSources?: readonly (string | null | undefined)[];
  /** 注入正文 UTF-8 字节上限（缺省 8 KiB） */
  maxBytes?: number;
}

/**
 * 规整注入字节上限：非法/非正数回退默认值，并向下取整。
 * @param value 调用方上限
 * @returns 生效的字节上限
 */
function normalizeMaxBytes(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return DEFAULT_CONTEXT_NOTES_INJECT_BYTES;
  }
  return Math.floor(value);
}

/**
 * 判定笔记正文是否已被既有前缀包含（内容去重）。
 * @param text 已去首尾空白的笔记正文
 * @param sources 既有前缀文本源
 * @returns 已包含返回 true
 */
function isAlreadyInPrefix(
  text: string,
  sources: readonly (string | null | undefined)[] | undefined,
): boolean {
  if (!sources || sources.length === 0) {
    return false;
  }
  return sources.some((source) => typeof source === 'string' && source.includes(text));
}

/**
 * 按 UTF-8 字节上限截断文本，不拆分 Unicode 码点。
 * @param text 原始文本
 * @param maxBytes 字节上限
 * @returns 截断后的文本
 */
export function truncateUtf8Bytes(text: string, maxBytes: number): string {
  if (maxBytes <= 0) {
    return '';
  }
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) {
    return text;
  }
  let used = 0;
  let out = '';
  for (const char of text) {
    const charBytes = Buffer.byteLength(char, 'utf8');
    if (used + charBytes > maxBytes) {
      break;
    }
    out += char;
    used += charBytes;
  }
  return out;
}

/**
 * 渲染当前段笔记自动注入块。
 * @param options 注入选项
 * @returns 注入块文本；无笔记或已被既有前缀包含时返回 null
 */
export function renderContextNotesInjectionBlock(
  options: ContextNotesInjectBlockOptions,
): string | null {
  const text = options.text?.trim() ?? '';
  if (!text) {
    return null;
  }
  if (isAlreadyInPrefix(text, options.existingPrefixSources)) {
    return null;
  }
  const maxBytes = normalizeMaxBytes(options.maxBytes);
  const clipped = truncateUtf8Bytes(text, maxBytes);
  const truncated = clipped.length < text.length;
  const body = truncated
    ? `${clipped}\n…（上下文笔记超出 ${maxBytes} 字节注入上限，已截断；完整内容可用 context_notes 读取）`
    : clipped;
  return `${CONTEXT_NOTES_INJECT_HEADER}\n${body}`;
}

/**
 * 从会话条目读取当前段笔记并渲染自动注入块。
 * @param options 条目与会话前缀选项
 * @returns 注入块文本；当前段无笔记或已被既有前缀包含时返回 null
 */
export function renderContextNotesInjectionFromEntries(
  options: ContextNotesInjectFromEntriesOptions,
): string | null {
  const view = readContextNotes(options.entries);
  return renderContextNotesInjectionBlock({
    text: view.current?.text,
    ...(options.existingPrefixSources
      ? { existingPrefixSources: options.existingPrefixSources }
      : {}),
    ...(options.maxBytes !== undefined ? { maxBytes: options.maxBytes } : {}),
  });
}
