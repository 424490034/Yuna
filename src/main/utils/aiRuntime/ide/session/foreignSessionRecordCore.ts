/**
 * 外部会话记录读取核心
 *
 * 口径：
 * - JSONL 按行解析，坏行与截断行只记跳过原因，不影响可读前缀；
 * - 字段读取只接受明确类型，缺失时返回空值；
 * - 时间戳同时兼容毫秒、秒与 ISO 字符串。
 */

import type { ForeignSkippedRecord } from './foreignSessionTypes';

/** 已解析的外部记录 */
export interface ForeignJsonRecord {
  /** 行号（从 1 开始） */
  line: number;
  /** 记录对象 */
  value: Record<string, unknown>;
}

/** 判断是否普通对象 */
export function isForeignRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** 读取字符串字段 */
export function foreignString(value: Record<string, unknown>, key: string): string | undefined {
  const field = value[key];
  return typeof field === 'string' && field.length > 0 ? field : undefined;
}

/** 读取数字字段 */
export function foreignNumber(value: Record<string, unknown>, key: string): number | undefined {
  const field = value[key];
  return typeof field === 'number' && Number.isFinite(field) ? field : undefined;
}

/** 读取毫秒时间戳（兼容秒与 ISO 字符串） */
export function foreignTimestamp(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 10_000_000_000 ? value * 1000 : value;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}

/** 去除控制字符与 ANSI 转义序列（按字符码处理，避免控制字符正则） */
function stripForeignControlChars(value: string): string {
  let out = '';
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 0x1b) {
      let cursor = index + 1;
      if (value[cursor] === '[') {
        cursor += 1;
        while (cursor < value.length) {
          const marker = value.charCodeAt(cursor);
          cursor += 1;
          if (marker >= 0x40 && marker <= 0x7e) {
            break;
          }
        }
      }
      out += ' ';
      index = cursor - 1;
      continue;
    }
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      out += ' ';
      continue;
    }
    out += value[index];
  }
  return out;
}

/** 清洗标题与摘要：去控制字符、折叠空白、去首尾空白 */
export function foreignCleanText(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const cleaned = stripForeignControlChars(value).replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

/** 压缩空白用于标题与摘要 */
export function foreignPreview(value: string | undefined): string | undefined {
  return foreignCleanText(value);
}

/**
 * 解析 JSONL 文本
 *
 * @param text 原始文本
 * @param skipped 跳过记录收集器
 * @returns 可读记录列表
 */
export function parseForeignJsonl(
  text: string,
  skipped: ForeignSkippedRecord[],
): ForeignJsonRecord[] {
  const normalized = text.replace(/^\uFEFF/, '');
  const lines = normalized.split(/\r?\n/);
  const records: ForeignJsonRecord[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index].trim();
    if (!raw) {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      skipped.push({ line: index + 1, reason: 'malformed-line', detail: 'JSON 解析失败' });
      continue;
    }
    if (!isForeignRecord(parsed)) {
      skipped.push({ line: index + 1, reason: 'unsupported-record', detail: '记录不是对象' });
      continue;
    }
    records.push({ line: index + 1, value: parsed });
  }
  return records;
}
