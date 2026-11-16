/**
 * toolResultRetentionCore — 结构化工具结果保留策略纯核心（洋葱圈 Core 层）
 * 职责：对超阈值的结构化结果（JSON/表格/二进制摘要）生成形态化预览，
 * 避免按纯文本头尾粗暴截断；完整原文仍由落盘层保存。纯逻辑无 IO。
 */

import { countLines } from './toolOutputMetaCore';
import {
  JSON_PARSE_MAX_CHARS,
  type StructuredToolResultShapeKind,
} from './toolResultShapeCore';

export { JSON_PARSE_MAX_CHARS };

/** 结构化保留形态（仅 JSON/表格/二进制摘要） */
export type StructuredRetentionKind = StructuredToolResultShapeKind;

/** JSON 骨架最多展示的键数 */
const JSON_MAX_KEYS = 24;
/** JSON 数组最多展示的样本项数 */
const JSON_MAX_ITEMS = 3;
/** JSON 字符串值的最大展示长度 */
const JSON_STRING_MAX = 80;
/** JSON 骨架最大层级 */
const JSON_MAX_DEPTH = 6;
/** JSON 骨架输出预算 */
const JSON_PREVIEW_BUDGET = 4_000;

/** 表格头部保留行数 */
const TABLE_HEAD_ROWS = 3;
/** 表格尾部保留行数 */
const TABLE_TAIL_ROWS = 4;
/** 表格单行最大展示长度 */
const TABLE_LINE_MAX = 500;
/** 表格采样长度 */
const TABLE_PROBE_CHARS = 64_000;

/** 二进制摘要最大展示行数 */
const BINARY_MAX_SUMMARY_LINES = 40;
/** 二进制摘要单行最大展示长度 */
const BINARY_LINE_KEEP = 160;
/** 二进制采样长度 */
const BINARY_PROBE_CHARS = 64_000;

/** 结构化保留结果 */
export interface StructuredRetentionResult {
  kind: StructuredRetentionKind;
  body: string;
  totalRows?: number;
  omittedRows?: number;
}

/** 结构化保留输入 */
export interface StructuredRetentionInput {
  kind: StructuredRetentionKind;
  text: string;
}

/** 截断单行并附省略量与行号 */
function capLine(line: string, max: number, lineNumber: number): string {
  if (line.length <= max) {
    return line;
  }
  const keep = max - 20;
  return `${line.slice(0, keep)} …[+${line.length - keep} chars: line ${lineNumber}]`;
}

/** 压缩字符串值（去换行 + 截断） */
function summarizeJsonString(value: string): string {
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length <= JSON_STRING_MAX ? flat : `${flat.slice(0, JSON_STRING_MAX)}…`;
}

/** 递归输出 JSON 骨架（深度与输出行数有上限） */
function appendJsonSummary(value: unknown, depth: number, out: string[]): void {
  const indent = '  '.repeat(depth);
  if (out.length > 400) {
    return;
  }
  if (value === null) {
    out.push(`${indent}null`);
    return;
  }
  if (typeof value === 'string') {
    out.push(`${indent}"${summarizeJsonString(value)}"`);
    return;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    out.push(`${indent}${String(value)}`);
    return;
  }
  if (Array.isArray(value)) {
    out.push(`${indent}[ ${value.length} items ]`);
    if (depth >= JSON_MAX_DEPTH) {
      return;
    }
    value.slice(0, JSON_MAX_ITEMS).forEach((item, index) => {
      out.push(`${indent}  [${index}]`);
      appendJsonSummary(item, depth + 2, out);
    });
    if (value.length > JSON_MAX_ITEMS) {
      out.push(`${indent}  … ${value.length - JSON_MAX_ITEMS} more items`);
    }
    return;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    out.push(`${indent}{ ${keys.length} keys }`);
    if (depth >= JSON_MAX_DEPTH) {
      return;
    }
    keys.slice(0, JSON_MAX_KEYS).forEach((key) => {
      out.push(`${indent}  "${key}":`);
      appendJsonSummary(record[key], depth + 2, out);
    });
    if (keys.length > JSON_MAX_KEYS) {
      out.push(`${indent}  … ${keys.length - JSON_MAX_KEYS} more keys`);
    }
    return;
  }
  out.push(`${indent}${String(value)}`);
}

/** 生成 JSON 骨架（解析失败/超体积上限返回 null） */
function summarizeJson(text: string): StructuredRetentionResult | null {
  if (text.length > JSON_PARSE_MAX_CHARS) {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const out: string[] = [];
  appendJsonSummary(value, 0, out);
  let body = out.join('\n');
  if (body.length > JSON_PREVIEW_BUDGET) {
    body = `${body.slice(0, JSON_PREVIEW_BUDGET)}\n… [JSON skeleton truncated]`;
  }
  return { kind: 'structured-json', body };
}

/** 生成表格摘要（表头 + 头尾样本 + 省略行数） */
function summarizeTable(text: string): StructuredRetentionResult | null {
  const prefix = text.slice(0, TABLE_PROBE_CHARS);
  const suffix = text.length > TABLE_PROBE_CHARS ? text.slice(-TABLE_PROBE_CHARS) : prefix;
  const headLines = prefix.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (headLines.length === 0) {
    return null;
  }
  const tailLines = suffix.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const totalRows = countLines(text);
  const header = capLine(headLines[0], TABLE_LINE_MAX, 1);
  const headRows = headLines
    .slice(1, 1 + TABLE_HEAD_ROWS)
    .map((line, index) => capLine(line, TABLE_LINE_MAX, index + 2));
  const tailStartRow = Math.max(1, totalRows - TABLE_TAIL_ROWS + 1);
  const tailRows = tailLines
    .slice(-TABLE_TAIL_ROWS)
    .map((line, index) => capLine(line, TABLE_LINE_MAX, tailStartRow + index));
  const omittedRows = Math.max(0, totalRows - 1 - headRows.length - tailRows.length);
  const body = [header, ...headRows];
  if (omittedRows > 0) {
    body.push(`[… ${omittedRows} rows omitted …]`);
  }
  body.push(...tailRows);
  return { kind: 'structured-table', body: body.join('\n'), totalRows, omittedRows };
}

/** 长 base64 载荷行 */
const BASE64_LINE = /^[A-Za-z0-9+/]{60,}={0,2}$/;
/** data URL 载荷行 */
const DATA_URL_LINE = /^data:[\w/+.-]+;base64,/i;

/** 是否为二进制载荷行 */
function isBinaryLine(line: string): boolean {
  const trimmed = line.trim();
  return DATA_URL_LINE.test(trimmed) || (trimmed.length >= 80 && BASE64_LINE.test(trimmed));
}

/** 生成二进制摘要（保留摘要行，载荷行折叠为占位） */
function summarizeBinary(text: string): StructuredRetentionResult | null {
  const probe = text.slice(0, BINARY_PROBE_CHARS);
  const truncated = text.length > probe.length;
  const lines = probe.split(/\r?\n/);
  const kept: string[] = [];
  let binaryLines = 0;
  let binaryChars = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim().length === 0) {
      continue;
    }
    if (isBinaryLine(line)) {
      binaryLines += 1;
      binaryChars += line.length;
      continue;
    }
    if (kept.length >= BINARY_MAX_SUMMARY_LINES) {
      break;
    }
    kept.push(capLine(line, BINARY_LINE_KEEP, index + 1));
  }
  if (kept.length === 0 && binaryLines === 0) {
    return null;
  }
  const body = [...kept];
  if (binaryLines > 0) {
    const suffix = truncated ? '+' : '';
    body.push(`[binary data omitted: ${binaryLines}${suffix} lines, ${binaryChars}${suffix} chars]`);
  }
  if (kept.length === 0 && text.length > 0) {
    body.push(`[binary payload: ${text.length} chars]`);
  }
  return { kind: 'structured-binary', body: body.join('\n') };
}

/** 生成结构化结果的形态化保留正文；不支持的形态返回 null */
export function buildStructuredRetention(
  input: StructuredRetentionInput,
): StructuredRetentionResult | null {
  if (input.kind === 'structured-json') {
    return summarizeJson(input.text);
  }
  if (input.kind === 'structured-table') {
    return summarizeTable(input.text);
  }
  return summarizeBinary(input.text);
}
