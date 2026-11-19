/**
 * 解析器共享构造与工具（AG2）
 * JSON 提取、字段安全读取、路径归一化、诊断构造与去重，供各格式解析模块复用。
 */
import path from 'node:path';
import { stripAnsiControlSequences } from '../terminal/ansiStripCore';
import type { CleanseSeverity } from './types';
import {
  type CleanseDiagnostic,
  type CleanseParserInput,
  type RawDiagnostic,
} from './cleanseTypes';

/** 从混排文本提取 JSON 值（整段失败时扫描平衡的 {} / [] 片段） */
export function parseJsonValues(text: string): unknown[] {
  const sanitized = stripAnsiControlSequences(text).trim();
  if (!sanitized) return [];
  try {
    return [JSON.parse(sanitized) as unknown];
  } catch {
    // 整段失败，继续扫描嵌套平衡片段
  }
  const values: unknown[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < sanitized.length; index += 1) {
    const char = sanitized[index];
    if (start < 0) {
      if (char !== '{' && char !== '[') continue;
      start = index;
      depth = 1;
      inString = false;
      escaped = false;
      continue;
    }
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{' || char === '[') depth += 1;
    else if (char === '}' || char === ']') depth -= 1;
    if (depth !== 0) continue;
    try {
      values.push(JSON.parse(sanitized.slice(start, index + 1)) as unknown);
    } catch {
      // 半截 JSON 片段丢弃
    }
    start = -1;
  }
  return values;
}

/** 未知值安全转对象 */
export function toRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** 未知值安全转数组 */
export function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** 对象字符串字段（空串视为缺省） */
export function stringField(record: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = record?.[key];
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/** 对象数字字段（NaN/Infinity 视为缺省） */
export function numberField(record: Record<string, unknown> | undefined, key: string): number | undefined {
  const value = record?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 对象嵌套对象字段 */
export function nestedRecord(
  record: Record<string, unknown> | undefined,
  key: string,
): Record<string, unknown> | undefined {
  return toRecord(record?.[key]);
}

/** 正整数收敛（0/负数/小数视为缺省） */
function positiveInt(value: number | undefined): number | undefined {
  return value !== undefined && Number.isInteger(value) && value > 0 ? value : undefined;
}

/** 严重级别归一：数字档位与常见字符串词面统一收敛三档 */
export function normalizeSeverity(value: string | number | undefined): CleanseSeverity {
  if (typeof value === 'number') {
    if (value >= 2) return 'error';
    return value === 1 ? 'warning' : 'info';
  }
  const text = (value ?? 'warning').toString().toLowerCase();
  if (text.includes('error') || text === 'fatal') return 'error';
  if (text.includes('warn') || text === 'convention' || text === 'refactor') return 'warning';
  return 'info';
}

/** 文件路径归一化：剥引号、file:// 解码、Windows 盘符前导斜杠纠正、相对解析、限定项目内、转 POSIX */
export function normalizeFile(rawFile: string, input: CleanseParserInput): string | undefined {
  let file = rawFile.trim().replace(/^['"]|['"]$/g, '');
  if (!file || file.startsWith('<')) return undefined;
  if (file.startsWith('file://')) {
    try {
      file = decodeURIComponent(new URL(file).pathname);
    } catch {
      return undefined;
    }
  }
  // info 部分工具（file URL / Maven）在 Windows 盘符前多写一个斜杠
  file = file.replace(/^\/([A-Za-z]:[\\/])/, '$1');
  const absolute = path.isAbsolute(file) ? path.normalize(file) : path.resolve(input.checkerCwd, file);
  const relative = path.relative(input.projectCwd, absolute);
  if (!relative || relative === '.' || relative === '..' || relative.startsWith(`..${path.sep}`)) return undefined;
  return relative.split(path.sep).join('/');
}

/** 中间态字段 → 统一诊断；消息为空或文件越界返回 undefined */
export function buildDiagnostic(input: CleanseParserInput, fields: RawDiagnostic): CleanseDiagnostic | undefined {
  const message = stripAnsiControlSequences(fields.message ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!message) return undefined;
  const file = fields.file ? normalizeFile(fields.file, input) : undefined;
  if (fields.file && !file) return undefined;
  return {
    checker: input.checker,
    file,
    line: positiveInt(fields.line),
    column: positiveInt(fields.column),
    rule: fields.rule?.trim() || undefined,
    severity: normalizeSeverity(fields.severity),
    message,
  };
}

/** 收集诊断并跳过无法构造的条目 */
export function pushDiagnostic(target: CleanseDiagnostic[], input: CleanseParserInput, fields: RawDiagnostic): void {
  const diagnostic = buildDiagnostic(input, fields);
  if (diagnostic) target.push(diagnostic);
}

/** go 位置串解析：file:line:col 或 file(line,col) */
export function parseGoPosition(value: string): { file: string; line?: number; column?: number } | undefined {
  const parenthesized = /^(.*?)\((\d+),(\d+)\)$/.exec(value.trim());
  if (parenthesized) {
    return {
      file: parenthesized[1],
      line: Number.parseInt(parenthesized[2], 10),
      column: Number.parseInt(parenthesized[3], 10),
    };
  }
  const colon = /^(.*?):(\d+)(?::(\d+))?$/.exec(value.trim());
  if (!colon) return undefined;
  return {
    file: colon[1],
    line: Number.parseInt(colon[2], 10),
    column: colon[3] ? Number.parseInt(colon[3], 10) : undefined,
  };
}

/** 诊断去重（文件/行列/规则/消息组合键） */
export function dedupeDiagnostics(diagnostics: CleanseDiagnostic[]): CleanseDiagnostic[] {
  const seen = new Set<string>();
  const unique: CleanseDiagnostic[] = [];
  for (const item of diagnostics) {
    const key = [item.file ?? '', item.line ?? '', item.column ?? '', item.rule ?? '', item.message].join('\u0000');
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  return unique;
}
