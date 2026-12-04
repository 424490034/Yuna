/**
 * mcpToolMetricsCore — MCP 工具调用指标纯核心。
 *
 * 语义：
 * - 仅记录真实发起的工具调用（成功/失败计数、最近/平均耗时）；
 * - 最近错误文本做凭据脱敏、单行折叠与长度截断，不落原始凭证；
 * - 无调用数据时序列化为 undefined，供上层渲染占位而非伪造 0。
 */

import { sanitizeDiagnosticText } from './host/errors';

// info 最近错误最大字符数（含省略号）
export const MCP_TOOL_ERROR_MAX_CHARS = 200;

// info 工具调用指标（对渲染层公开的脱敏快照）
export interface McpToolCallMetrics {
  // info 成功调用次数
  successCount: number;
  // info 失败调用次数
  failureCount: number;
  // info 已完成调用总次数
  totalCount: number;
  // info 最近一次调用耗时（毫秒）
  lastDurationMs?: number;
  // info 平均调用耗时（毫秒，四舍五入）
  averageDurationMs?: number;
  // info 最近一次失败错误（已脱敏、限长）
  lastError?: string;
  // info 最近一次失败时间戳
  lastErrorAt?: number;
}

// info URL 用户信息脱敏（scheme://user:pass@host → scheme://[redacted]@host）
const URL_USERINFO = /(\b[a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/gi;

// info Cookie 头/键值脱敏
const COOKIE_VALUE = /(\bcookie\s*[:=]\s*)[^\r\n;]+/gi;

// info 创建空指标（无调用数据）
export function createMcpToolCallMetrics(): McpToolCallMetrics {
  return {
    successCount: 0,
    failureCount: 0,
    totalCount: 0,
  };
}

// info 耗时归一：非有限值/负值归零，其余四舍五入
export function normalizeMcpToolDurationMs(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.round(value);
}

// info 计算追加一次调用后的平均耗时
function computeAverageDurationMs(metrics: McpToolCallMetrics, durationMs: number): number {
  // info 追加前的调用总次数
  const previousTotal = metrics.totalCount;
  // info 追加前的平均耗时（无历史时按 0 参与加权）
  const previousAverage = metrics.averageDurationMs ?? 0;
  // info 追加后的调用总次数
  const nextTotal = previousTotal + 1;
  return Math.round((previousAverage * previousTotal + durationMs) / nextTotal);
}

// info 成功记录入参
export interface RecordMcpToolCallSuccessInput {
  // info 当前指标（允许空，兼容旧托管实例）
  metrics?: McpToolCallMetrics;
  // info 本次调用耗时（毫秒）
  durationMs: number;
}

// info 记录一次成功调用
export function recordMcpToolCallSuccess(input: RecordMcpToolCallSuccessInput): McpToolCallMetrics {
  // info 缺失时按空指标起步
  const base = input.metrics ?? createMcpToolCallMetrics();
  // info 归一后的本次耗时
  const durationMs = normalizeMcpToolDurationMs(input.durationMs);
  return {
    ...base,
    successCount: base.successCount + 1,
    totalCount: base.totalCount + 1,
    lastDurationMs: durationMs,
    averageDurationMs: computeAverageDurationMs(base, durationMs),
  };
}

// info 失败记录入参
export interface RecordMcpToolCallFailureInput {
  // info 当前指标（允许空，兼容旧托管实例）
  metrics?: McpToolCallMetrics;
  // info 本次调用耗时（毫秒）
  durationMs: number;
  // info 原始错误文本（进入脱敏流程）
  errorMessage: string;
  // info 失败时间戳（毫秒）
  now: number;
}

// info 记录一次失败调用
export function recordMcpToolCallFailure(input: RecordMcpToolCallFailureInput): McpToolCallMetrics {
  // info 缺失时按空指标起步
  const base = input.metrics ?? createMcpToolCallMetrics();
  // info 归一后的本次耗时
  const durationMs = normalizeMcpToolDurationMs(input.durationMs);
  return {
    ...base,
    failureCount: base.failureCount + 1,
    totalCount: base.totalCount + 1,
    lastDurationMs: durationMs,
    averageDurationMs: computeAverageDurationMs(base, durationMs),
    lastError: sanitizeMcpToolErrorText(input.errorMessage) || '工具调用失败',
    lastErrorAt: input.now,
  };
}

// info 错误文本脱敏、单行折叠与限长
export function sanitizeMcpToolErrorText(value: string): string {
  if (!value) {
    return '';
  }
  // info 折叠换行/连续空白，避免污染单行展示
  const collapsed = value.replace(/\s+/g, ' ').trim();
  // info 先做 URL 用户信息与 Cookie 脱敏，再复用通用凭据脱敏
  const redacted = sanitizeDiagnosticText(
    collapsed.replace(URL_USERINFO, '$1[redacted]@').replace(COOKIE_VALUE, '$1[redacted]'),
    MCP_TOOL_ERROR_MAX_CHARS + 64,
  ).trim();
  if (redacted.length <= MCP_TOOL_ERROR_MAX_CHARS) {
    return redacted;
  }
  return `${redacted.slice(0, MCP_TOOL_ERROR_MAX_CHARS - 1)}…`;
}

// info 判断普通对象（排除数组与 null）
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 从工具错误结果内容中提取首段文本错误（找不到时给通用文案）
export function extractMcpToolResultErrorText(content: unknown): string {
  if (Array.isArray(content)) {
    for (const part of content) {
      if (isRecord(part) && part.type === 'text' && typeof part.text === 'string') {
        return sanitizeMcpToolErrorText(part.text) || '工具返回错误';
      }
    }
  }
  return '工具返回错误';
}

// info 序列化指标：无调用数据返回 undefined（渲染层据此展示占位）
export function serializeMcpToolMetrics(
  metrics: McpToolCallMetrics | undefined,
): McpToolCallMetrics | undefined {
  if (!metrics || metrics.totalCount <= 0) {
    return undefined;
  }
  return { ...metrics };
}
