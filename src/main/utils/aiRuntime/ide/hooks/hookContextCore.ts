/**
 * 钩子附加上下文内核
 *
 * 口径：
 * - 工具执行边界没有跨轮注入通道，附加上下文显式丢弃并记录；
 * - 丢弃原因固定，便于观测侧区分「未实现」与「执行失败」。
 */

/** 附加上下文丢弃原因：当前工具边界没有跨轮注入通道 */
export const HOOK_CONTEXT_DISCARD_REASON = 'no-next-turn-injection';

/** 观测日志签名 */
export type HookContextLog = (message: string, data?: Record<string, unknown>) => void;

/** 钩子阶段 */
export type HookContextPhase = 'pre-tool' | 'post-tool' | 'session-end' | 'pre-shutdown';

/**
 * 记录并丢弃钩子附加上下文
 *
 * @param log 观测日志
 * @param phase 钩子阶段
 * @param context 附加上下文
 * @param meta 附加观测字段
 */
export function discardHookContext(
  log: HookContextLog | undefined,
  phase: HookContextPhase,
  context: readonly string[],
  meta?: Record<string, unknown>,
): void {
  if (context.length === 0) {
    return;
  }
  log?.('hook additional context discarded', {
    phase,
    reason: HOOK_CONTEXT_DISCARD_REASON,
    additionalContext: context,
    ...meta,
  });
}
