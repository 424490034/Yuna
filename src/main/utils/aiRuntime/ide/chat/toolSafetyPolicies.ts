/** 工具安全策略：按工具实际参数判定副作用（未确认的动作一律按 exec 保守处理）。 */
import type { ToolEffect } from './toolEffectCore';
import { isLspAction, isReadonlyLspAction } from './lspToolMapping';

/**
 * 解析 LSP 调用的副作用：仅已知只读 action 可并行，其余（含未知入参）按 exec 串行。
 * @param input LSP 工具入参
 * @returns read 或 exec
 */
export function resolveLspToolEffect(input: unknown): ToolEffect {
  const action =
    input !== null && typeof input === 'object'
      ? (input as { action?: unknown }).action
      : undefined;
  return isLspAction(action) && isReadonlyLspAction(action) ? 'read' : 'exec';
}

/**
 * 解析上下文笔记调用的副作用：省略 text 为读取；显式传入字符串为写入会话状态。
 * @param input 上下文笔记入参
 * @returns read 或 exec（写入会话状态按独占处理）
 */
export function resolveContextNotesToolEffect(input: unknown): ToolEffect {
  if (input === null || typeof input !== 'object') return 'exec';
  return (input as { text?: unknown }).text === undefined ? 'read' : 'exec';
}
