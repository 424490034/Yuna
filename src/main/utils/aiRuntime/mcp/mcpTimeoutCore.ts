/**
 * mcpTimeoutCore — MCP 工具超时分层纯核心
 * 1. 超时解析分层：env 部署级覆盖 > server 配置 > 默认值；0/负数 = 关闭超时
 * 2. 错误分类：区分「调用方主动取消」与「超时」，避免取消被误报成超时（或反之）
 *    导致上游重试/提示语义错乱
 */

/** 默认工具调用超时（60s，与既有行为一致） */
export const DEFAULT_MCP_TOOL_TIMEOUT_MS = 60_000;

/** 超时 env 变量名（YUNA_MCP_TOOL_TIMEOUT_MS，0 显式关闭） */
export const MCP_TOOL_TIMEOUT_ENV = 'YUNA_MCP_TOOL_TIMEOUT_MS';

/**
 * 解析工具调用超时毫秒数
 * 优先级：env（≥0，0=关闭）> server 配置 timeout（0=关闭）> 默认 60s
 * @param configTimeout server 配置的超时（可缺失）
 * @param envRaw env 原始字符串（注入便于测试；缺省读 process.env）
 * @returns 0 表示不启用超时
 */
export function resolveMcpToolTimeoutMs(configTimeout?: number, envRaw?: string): number {
  const raw = (envRaw ?? process.env[MCP_TOOL_TIMEOUT_ENV] ?? '').trim();
  if (raw !== '') {
    const value = Number(raw);
    if (Number.isFinite(value) && value >= 0) {
      return value;
    }
  }
  if (typeof configTimeout === 'number' && Number.isFinite(configTimeout) && configTimeout >= 0) {
    return configTimeout;
  }
  return DEFAULT_MCP_TOOL_TIMEOUT_MS;
}

/** MCP 工具错误分类 */
export type McpToolErrorKind = 'caller-abort' | 'timeout' | 'other';

/** 超时类错误文案特征（SDK 请求超时抛 McpError "Timeout exceeded"/"timed out"，本项目超时含「超时」） */
const TIMEOUT_ERROR_PATTERN = /timed? ?out|timeout|超时| deadline exceeded/i;
/** 调用方取消类错误特征（AbortError / 中止 / 取消） */
const CALLER_ABORT_PATTERN = /^aborterror$|aborted|was aborted|取消|cancel/i;

/**
 * 分类工具调用错误：调用方主动取消 / 超时 / 其他
 * 取消优先于超时判定（信号先于定时器触发时不应误报超时）
 * @param err 捕获到的错误
 * @param callerAborted 调用方 AbortController 是否已中止（由调用方传入，最可靠信号）
 */
export function classifyMcpToolError(err: unknown, callerAborted: boolean): McpToolErrorKind {
  if (callerAborted) {
    return 'caller-abort';
  }
  const name = (err as { name?: unknown } | null | undefined)?.name;
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : String(err ?? '');
  if (typeof name === 'string' && CALLER_ABORT_PATTERN.test(name)) {
    return 'caller-abort';
  }
  if (TIMEOUT_ERROR_PATTERN.test(message)) {
    return 'timeout';
  }
  if (CALLER_ABORT_PATTERN.test(message)) {
    return 'caller-abort';
  }
  return 'other';
}

/**
 * 生成带分类前缀的错误消息（保持原始信息完整，仅前置归类便于上游与用户感知）
 * @param kind 错误分类
 * @param timeoutMs 启用的超时值（0=未启用）
 * @param toolName 工具名（观测用）
 * @param originalMessage 原始错误消息
 */
export function buildMcpToolErrorMessage(
  kind: McpToolErrorKind,
  timeoutMs: number,
  toolName: string,
  originalMessage: string,
): string {
  if (kind === 'timeout') {
    const detail = timeoutMs > 0 ? `${timeoutMs}ms` : '未启用';
    return `MCP 工具 "${toolName}" 执行超时（上限 ${detail}）：${originalMessage}`;
  }
  if (kind === 'caller-abort') {
    return `MCP 工具 "${toolName}" 已被取消：${originalMessage}`;
  }
  return originalMessage;
}
