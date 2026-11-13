/**
 * mcpReplayGuardCore — MCP 工具调用防重放纯核心
 *
 * 语义约束（防副作用重复执行）：
 * - 请求已发出但响应未达（超时/连接中断）时，服务端可能已执行该工具调用；
 * - 副作用类工具（未声明只读）此场景不自动重发，返回「请求可能已执行」错误，
 *   由调用方确认副作用后再决定是否重试；
 * - 只读工具（注解 readOnlyHint=true）允许重试；
 * - 401 鉴权拒绝属服务端在执行前明确拦截，不在防重放范围（由重鉴权引擎负责）。
 */

import type { McpToolErrorKind } from './mcpTimeoutCore';
import type { McpToolAnnotations } from './types';
import { classifyMcpTransportFailure } from './mcpTransportFailureCore';

/** 请求可能已执行的风险分类 */
export type McpReplayRiskKind = 'timeout' | 'connection-lost' | 'none';

/** 兜底连接中断特征（未命中结构化分类时保守判定） */
const CONNECTION_LOST_PATTERN = /network error/i;

/**
 * 判定工具是否只读：仅注解显式 readOnlyHint=true 认定只读；
 * 无注解或未声明时按副作用处理（保守，宁可多问不可错做）
 */
export function isMcpToolReadonly(annotations?: McpToolAnnotations): boolean {
  return annotations?.readOnlyHint === true;
}

/**
 * 分类防重放风险：请求已发出且响应未达（超时/连接中断）→ 可能已执行；
 * 调用方主动取消不属防重放场景（取消优先于超时判定，未达服务端执行的语义由分类保证）
 *
 * @param err 捕获到的错误
 * @param errorKind 超时核心的错误分类（timeout/caller-abort/other）
 */
export function classifyMcpReplayRisk(err: unknown, errorKind: McpToolErrorKind): McpReplayRiskKind {
  if (errorKind === 'timeout') return 'timeout';
  if (errorKind === 'caller-abort') return 'none';
  const failure = classifyMcpTransportFailure(err, 'send');
  // info 建连类失败（DNS/socket-open/拒绝/不可达）请求未送达，不属防重放场景
  if (failure.kind === 'connect') return 'none';
  // info 重置/EOF 发生在请求发出后，服务端可能已执行
  if (failure.kind === 'reset' || failure.kind === 'eof') return 'connection-lost';
  const message = err instanceof Error ? err.message : String(err ?? '');
  return CONNECTION_LOST_PATTERN.test(message) ? 'connection-lost' : 'none';
}

/** 防重放决策：请求可能已执行且工具为副作用类 → 禁止自动重发 */
export function shouldBlockReplay(input: {
  // info 工具是否只读（只读工具允许重试）
  readonlyTool: boolean;
  // info 防重放风险分类
  risk: McpReplayRiskKind;
}): boolean {
  return input.risk !== 'none' && !input.readonlyTool;
}

/**
 * 生成「请求可能已执行」错误文案（走既有错误链路，措辞明确）
 *
 * @param toolName 工具名
 * @param risk 防重放风险分类（决定原因措辞）
 */
export function buildMcpReplayBlockedMessage(toolName: string, risk: McpReplayRiskKind): string {
  const reason = risk === 'timeout' ? '执行超时' : '连接中断';
  return `MCP 工具 "${toolName}" ${reason}：请求已到达服务端，可能已执行；副作用工具不自动重发，请先确认执行结果再决定是否重试`;
}

/**
 * 提取工具注解（协议形状校验，畸形输入回退 undefined）
 *
 * @param raw 服务端返回的 annotations 原始值
 */
export function extractToolAnnotations(raw: unknown): McpToolAnnotations | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const source = raw as Record<string, unknown>;
  // info 仅取协议声明的注解字段，类型不符的字段丢弃
  const annotations: McpToolAnnotations = {};
  if (typeof source.title === 'string') annotations.title = source.title;
  if (typeof source.readOnlyHint === 'boolean') annotations.readOnlyHint = source.readOnlyHint;
  if (typeof source.destructiveHint === 'boolean') annotations.destructiveHint = source.destructiveHint;
  if (typeof source.idempotentHint === 'boolean') annotations.idempotentHint = source.idempotentHint;
  if (typeof source.openWorldHint === 'boolean') annotations.openWorldHint = source.openWorldHint;
  return Object.keys(annotations).length > 0 ? annotations : undefined;
}
