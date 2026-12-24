/**
 * 本地 LLM 开发者诊断日志。
 *
 * 每条诊断只包含时间、稳定故障码与经过白名单清洗的结构化详情，写入调用方注入的日志目录。
 * 令牌、堆栈、原始底层错误文本等不安全内容会在落盘前被丢弃，写入失败也不会影响主流程。
 */

import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import {
  LOCAL_LLM_DIAGNOSTIC_KEY_REGEX,
  LOCAL_LLM_FAULT_CODES,
  LOCAL_LLM_FAULT_CODE_LIST,
  type LocalLlmDiagnosticDetail,
  type LocalLlmDiagnosticValue,
  type LocalLlmFault,
  type LocalLlmFaultCode,
} from '../../../shared/localLlm/contracts';

// 诊断日志的默认文件名
export const LOCAL_LLM_DIAGNOSTICS_FILE_NAME = 'local-llm-diagnostics.jsonl';

// 诊断记录格式版本号
export const LOCAL_LLM_DIAGNOSTICS_VERSION = 1;

// 诊断详情允许的最大嵌套深度
const MAX_DIAGNOSTIC_DEPTH = 6;

// 单个对象允许保留的最大字段数
const MAX_DIAGNOSTIC_KEYS = 64;

// 单个数组允许保留的最大元素数
const MAX_DIAGNOSTIC_ARRAY_ITEMS = 32;

// 单个字符串值允许的最大长度
const MAX_DIAGNOSTIC_STRING_LENGTH = 160;

// 允许保留的普通诊断字符串形态：标识符、版本号与安全路径
const SAFE_DIAGNOSTIC_STRING_REGEX = /^[A-Za-z0-9_.:@/\\+\-=]{1,160}$/;

// 敏感词检测，覆盖令牌、鉴权、凭据与堆栈相关片段
const UNSAFE_DIAGNOSTIC_TEXT_REGEX =
  /(?:token|tok[_-]|secret|password|passwd|authorization|bearer|cookie|credential|api[_-]?key|stack|trace)/i;

// 常见凭据前缀检测，避免把长随机串当作普通标识写入日志
const CREDENTIAL_LIKE_REGEX =
  /^(?:eyJ[A-Za-z0-9_-]*\.|(?:sk|pk)-[A-Za-z0-9_-]{6,}|(?:ghp|gho|ghs|ghu)_[A-Za-z0-9]{6,}|(?:AKIA|ASIA)[A-Z0-9]{6,}|xox[baprs]-[A-Za-z0-9-]{6,})/;

// UUID 形态的不透明值，不作为普通诊断字符串保留
const UUID_LIKE_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 纯字母数字或 base64 形态的长不透明值，可能是令牌或摘要
const OPAQUE_VALUE_REGEX = /^(?:[A-Za-z0-9]{20,}|[A-Za-z0-9+/]{24,}={0,2})$/;

// 禁止进入诊断详情的对象键
const FORBIDDEN_DIAGNOSTIC_KEYS = new Set([
  '__proto__',
  'prototype',
  'constructor',
]);

// 一条写入开发者日志的诊断记录
export interface LocalLlmDiagnosticLogEntry {
  // 诊断记录格式版本号
  version: typeof LOCAL_LLM_DIAGNOSTICS_VERSION;
  // 记录时间（ISO-8601 字符串）
  timestamp: string;
  // 已清洗的稳定故障
  fault: LocalLlmFault;
}

// 诊断日志写入选项
export interface LocalLlmDiagnosticsOptions {
  // 开发者日志目录，由调用方注入
  logDir: string;
  // 日志文件名；缺省使用默认文件名
  fileName?: string;
  // 可注入的时钟
  now?: () => Date;
}

// 判断运行时值是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 判断字符串是否适合写入诊断日志
function isSafeDiagnosticString(value: string): boolean {
  if (value.length === 0 || value.length > MAX_DIAGNOSTIC_STRING_LENGTH) {
    return false;
  }
  if (!SAFE_DIAGNOSTIC_STRING_REGEX.test(value)) {
    return false;
  }
  if (UNSAFE_DIAGNOSTIC_TEXT_REGEX.test(value)) {
    return false;
  }
  if (CREDENTIAL_LIKE_REGEX.test(value)) {
    return false;
  }
  if (UUID_LIKE_REGEX.test(value) || OPAQUE_VALUE_REGEX.test(value)) {
    return false;
  }
  // 不含路径分隔符的超长不透明字符串可能是令牌或摘要，统一丢弃
  if (value.length >= 48 && !/[\\/]/.test(value)) {
    return false;
  }
  return true;
}

// 递归清洗单个诊断值，不安全时返回 undefined 表示丢弃
function sanitizeLocalLlmDiagnosticValue(
  value: unknown,
  depth: number,
): LocalLlmDiagnosticValue | undefined {
  if (value === null) {
    return null;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'string') {
    return isSafeDiagnosticString(value) ? value : undefined;
  }
  if (depth >= MAX_DIAGNOSTIC_DEPTH) {
    return undefined;
  }
  if (Array.isArray(value)) {
    const items: LocalLlmDiagnosticValue[] = [];
    for (const item of value.slice(0, MAX_DIAGNOSTIC_ARRAY_ITEMS)) {
      const sanitized = sanitizeLocalLlmDiagnosticValue(item, depth + 1);
      if (sanitized !== undefined) {
        items.push(sanitized);
      }
    }
    return items;
  }
  if (isRecord(value)) {
    const sanitizedRecord = sanitizeDetailRecord(value, depth + 1);
    return Object.keys(sanitizedRecord).length > 0
      ? sanitizedRecord
      : undefined;
  }
  return undefined;
}

// 清洗诊断详情对象：只保留合法键，并递归过滤值
function sanitizeDetailRecord(
  record: Record<string, unknown>,
  depth: number,
): LocalLlmDiagnosticDetail {
  const result: LocalLlmDiagnosticDetail = {};
  let keptKeys = 0;
  for (const key of Object.keys(record)) {
    if (keptKeys >= MAX_DIAGNOSTIC_KEYS) {
      break;
    }
    if (
      FORBIDDEN_DIAGNOSTIC_KEYS.has(key) ||
      !LOCAL_LLM_DIAGNOSTIC_KEY_REGEX.test(key)
    ) {
      continue;
    }
    const sanitized = sanitizeLocalLlmDiagnosticValue(record[key], depth);
    if (sanitized === undefined) {
      continue;
    }
    result[key] = sanitized;
    keptKeys += 1;
  }
  return result;
}

// 清洗结构化诊断详情；空结果或非对象返回 null
export function sanitizeLocalLlmDiagnosticDetail(
  detail: unknown,
): LocalLlmDiagnosticDetail | null {
  if (!isRecord(detail)) {
    return null;
  }
  const sanitized = sanitizeDetailRecord(detail, 0);
  return Object.keys(sanitized).length > 0 ? sanitized : null;
}

// 把任意运行时故障收敛为契约内故障码与安全详情
function normalizeDiagnosticFault(fault: unknown): LocalLlmFault {
  if (!isRecord(fault)) {
    return { code: LOCAL_LLM_FAULT_CODES.unknownError, detail: null };
  }
  const rawCode = fault.code;
  const code =
    typeof rawCode === 'string' &&
    (LOCAL_LLM_FAULT_CODE_LIST as readonly string[]).includes(rawCode)
      ? (rawCode as LocalLlmFaultCode)
      : LOCAL_LLM_FAULT_CODES.unknownError;
  return { code, detail: sanitizeLocalLlmDiagnosticDetail(fault.detail) };
}

// 本地 LLM 开发者诊断日志写入器
export class LocalLlmDiagnostics {
  // 诊断日志文件的完整路径
  readonly logFilePath: string;

  // 可注入的时钟
  private readonly now: () => Date;

  // 串行写入队列的尾部承诺
  private queue: Promise<void> = Promise.resolve();

  // 创建诊断写入器
  constructor(options: LocalLlmDiagnosticsOptions) {
    const fileName = options.fileName ?? LOCAL_LLM_DIAGNOSTICS_FILE_NAME;
    this.logFilePath = path.join(options.logDir, fileName);
    this.now = options.now ?? (() => new Date());
  }

  // 按 LocalLlmFault 追加一条诊断；任何失败都不会抛出
  recordFault(fault: LocalLlmFault): Promise<void> {
    return this.runExclusive(async () => {
      try {
        const normalizedFault = normalizeDiagnosticFault(fault);
        const entry: LocalLlmDiagnosticLogEntry = {
          version: LOCAL_LLM_DIAGNOSTICS_VERSION,
          timestamp: this.now().toISOString(),
          fault: normalizedFault,
        };
        const line = `${JSON.stringify(entry)}\n`;
        await mkdir(path.dirname(this.logFilePath), { recursive: true });
        await appendFile(this.logFilePath, line, {
          encoding: 'utf8',
          mode: 0o600,
        });
      } catch {
        // 诊断写入失败不得影响主流程，也不得把底层错误透传到用户侧
      }
    });
  }

  // 把写入任务排入串行队列
  private runExclusive(task: () => Promise<void>): Promise<void> {
    const result = this.queue.then(task, task);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}
