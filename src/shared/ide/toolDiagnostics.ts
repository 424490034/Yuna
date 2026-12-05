/**
 * 工具结果诊断的跨进程契约与归一化。
 *
 * 内核回注的诊断消息文本形如 `file:line:col [severity] message`；
 * 同时兼容结构化数组、`{ messages: string[] }` 包装与 JSON 载荷，字段缺失不补造。
 */

/** 诊断严重度（按展示优先级从高到低） */
export type ToolDiagnosticSeverity = 'error' | 'warning' | 'info' | 'hint';

/** 单条诊断 */
export interface ToolDiagnostic {
  /** 严重度 */
  severity: ToolDiagnosticSeverity;
  /** 诊断消息 */
  message: string;
  /** 文件路径（存在时） */
  file?: string;
  /** 行号（1 起，存在时） */
  line?: number;
  /** 列号（1 起，存在时） */
  column?: number;
}

/** 严重度别名（兼容大小写、单字母与 LSP 数字档位） */
const SEVERITY_ALIASES: Record<string, ToolDiagnosticSeverity> = {
  error: 'error',
  errors: 'error',
  err: 'error',
  e: 'error',
  '1': 'error',
  warning: 'warning',
  warnings: 'warning',
  warn: 'warning',
  w: 'warning',
  '2': 'warning',
  info: 'info',
  information: 'info',
  informational: 'info',
  notice: 'info',
  i: 'info',
  '3': 'info',
  hint: 'hint',
  hints: 'hint',
  suggestion: 'hint',
  h: 'hint',
  '4': 'hint',
};

/** 读取普通对象记录 */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** 读取非空字符串（去首尾空白） */
function readString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/** 读取正整数（数字或可解析字符串；非正数返回 undefined） */
function readPositiveInteger(value: unknown): number | undefined {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN;
  if (!Number.isFinite(parsed)) {
    return undefined;
  }
  const integer = Math.trunc(parsed);
  return integer > 0 ? integer : undefined;
}

/** 归一化严重度：支持文本别名与 LSP 数字档位 */
export function normalizeDiagnosticSeverity(value: unknown): ToolDiagnosticSeverity | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return SEVERITY_ALIASES[String(Math.trunc(value))] ?? null;
  }
  const text = readString(value);
  return text ? SEVERITY_ALIASES[text.toLowerCase()] ?? null : null;
}

/** 组装单条诊断（消息为空或严重度非法时返回 null） */
function buildDiagnostic(input: {
  severity: ToolDiagnosticSeverity;
  message: string | undefined;
  file?: string | undefined;
  line?: unknown;
  column?: unknown;
}): ToolDiagnostic | null {
  const message = readString(input.message);
  if (!message) {
    return null;
  }
  const file = readString(input.file);
  const line = readPositiveInteger(input.line);
  const column = readPositiveInteger(input.column);
  return {
    severity: input.severity,
    message,
    ...(file ? { file } : {}),
    ...(line !== undefined ? { line } : {}),
    ...(column !== undefined ? { column } : {}),
  };
}

/** 解析 `file:line:col [severity] message` 文本；不匹配返回 null */
export function parseDiagnosticLine(line: string): ToolDiagnostic | null {
  const text = line.trim();
  if (!text) {
    return null;
  }
  const withColumn = text.match(/^(.*?):(\d+):(\d+)\s*(?:-\s*)?\[([a-zA-Z]+)\]\s*(.+)$/);
  if (withColumn) {
    const severity = normalizeDiagnosticSeverity(withColumn[4]);
    if (severity) {
      return buildDiagnostic({
        severity,
        message: withColumn[5],
        file: withColumn[1],
        line: withColumn[2],
        column: withColumn[3],
      });
    }
  }
  const withLine = text.match(/^(.*?):(\d+)\s*(?:-\s*)?\[([a-zA-Z]+)\]\s*(.+)$/);
  if (withLine) {
    const severity = normalizeDiagnosticSeverity(withLine[3]);
    if (severity) {
      return buildDiagnostic({
        severity,
        message: withLine[4],
        file: withLine[1],
        line: withLine[2],
      });
    }
  }
  const bare = text.match(/^\[([a-zA-Z]+)\]\s*(.+)$/);
  if (bare) {
    const severity = normalizeDiagnosticSeverity(bare[1]);
    if (severity) {
      return buildDiagnostic({ severity, message: bare[2] });
    }
  }
  const prefixed = text.match(/^(error|warning|warn|info|information|hint)\s*[:：-]\s*(.+)$/i);
  if (prefixed) {
    const severity = normalizeDiagnosticSeverity(prefixed[1]);
    if (severity) {
      return buildDiagnostic({ severity, message: prefixed[2] });
    }
  }
  return null;
}

/** 归一化单条诊断（字符串或结构化对象） */
export function normalizeDiagnostic(value: unknown): ToolDiagnostic | null {
  if (typeof value === 'string') {
    return parseDiagnosticLine(value);
  }
  const record = asRecord(value);
  if (!record) {
    return null;
  }
  const severity = normalizeDiagnosticSeverity(
    record.severity ?? record.level ?? record.kind ?? record.type,
  );
  if (!severity) {
    return null;
  }
  const range = asRecord(record.range);
  const start = asRecord(range?.start);
  return buildDiagnostic({
    severity,
    message: readString(
      record.message ?? record.msg ?? record.text ?? record.description ?? record.detail,
    ),
    file: readString(
      record.file ?? record.path ?? record.filePath ?? record.relPath ?? record.filename,
    ),
    line: record.line ?? record.lineNo ?? record.startLine ?? record.lineNumber ?? start?.line,
    column:
      record.column ??
      record.col ??
      record.startColumn ??
      record.character ??
      start?.character,
  });
}

/** 归一化诊断载荷：兼容数组、文本多行与 `{ messages }` / `{ diagnostics }` 包装 */
export function normalizeToolDiagnostics(raw: unknown): ToolDiagnostic[] {
  if (raw === null || raw === undefined) {
    return [];
  }
  if (typeof raw === 'string') {
    return raw
      .split(/\r?\n/)
      .map((line) => parseDiagnosticLine(line))
      .filter((item): item is ToolDiagnostic => item !== null);
  }
  if (Array.isArray(raw)) {
    return raw
      .map((item) => normalizeDiagnostic(item))
      .filter((item): item is ToolDiagnostic => item !== null);
  }
  const record = asRecord(raw);
  if (!record) {
    return [];
  }
  if (Array.isArray(record.diagnostics)) {
    return normalizeToolDiagnostics(record.diagnostics);
  }
  if (Array.isArray(record.messages)) {
    return normalizeToolDiagnostics(record.messages);
  }
  if (Array.isArray(record.items)) {
    return normalizeToolDiagnostics(record.items);
  }
  const single = normalizeDiagnostic(record);
  return single ? [single] : [];
}
