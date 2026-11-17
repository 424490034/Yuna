/**
 * 钩子附加上下文内核
 *
 * 口径：
 * - 工具边界采集的附加上下文按会话/代理作用域入队，下一次模型请求前消费；
 * - 同一作用域内按到达顺序去重，队列有条数上限，防止异常钩子无限堆积；
 * - 会话结束/退出前等没有跨轮注入通道的阶段仍显式丢弃并记录。
 */

/** 附加上下文丢弃原因：当前工具边界没有跨轮注入通道 */
export const HOOK_CONTEXT_DISCARD_REASON = 'no-next-turn-injection';

/** 单作用域待注入上下文上限 */
export const HOOK_CONTEXT_QUEUE_MAX_ITEMS = 20;

/** 待注入上下文作用域上限（线程/代理维度，FIFO 淘汰防长期会话增长） */
export const HOOK_CONTEXT_MAX_SCOPES = 200;

/** 上下文队列作用域（会话 + 可选代理 id，主子代理互不串扰） */
export interface HookContextScope {
  /** 会话线程 id */
  threadId: string;
  /** 子代理 id（主轮为空） */
  agentId?: string;
}

/** 生成上下文队列作用域键 */
export function buildHookContextScopeKey(scope: HookContextScope): string {
  return `${scope.threadId}\u0000${scope.agentId ?? ''}`;
}

/** 作用域待注入上下文队列 */
const pendingHookContexts = new Map<string, string[]>();

/**
 * 追加待注入的附加上下文（同作用域按顺序去重，超上限丢弃最早条目）
 *
 * @param scopeKey 作用域键
 * @param contexts 附加上下文列表
 */
export function enqueueHookAdditionalContext(
  scopeKey: string,
  contexts: readonly string[],
): void {
  if (!scopeKey || contexts.length === 0) {
    return;
  }
  // info 新作用域先做容量保障：超上限按写入顺序淘汰最早作用域
  if (!pendingHookContexts.has(scopeKey)) {
    while (pendingHookContexts.size >= HOOK_CONTEXT_MAX_SCOPES) {
      const oldest = pendingHookContexts.keys().next();
      if (oldest.done) {
        break;
      }
      pendingHookContexts.delete(oldest.value);
    }
  }
  const queue = pendingHookContexts.get(scopeKey) ?? [];
  for (const value of contexts) {
    const text = value.trim();
    if (!text || queue.includes(text)) {
      continue;
    }
    queue.push(text);
  }
  while (queue.length > HOOK_CONTEXT_QUEUE_MAX_ITEMS) {
    queue.shift();
  }
  if (queue.length > 0) {
    pendingHookContexts.set(scopeKey, queue);
  }
}

/**
 * 取出并清空指定作用域的待注入上下文
 *
 * @param scopeKey 作用域键
 * @returns 按到达顺序排列的上下文
 */
export function takeHookAdditionalContext(scopeKey: string): string[] {
  const queue = pendingHookContexts.get(scopeKey);
  if (!queue || queue.length === 0) {
    return [];
  }
  pendingHookContexts.delete(scopeKey);
  return queue;
}

/**
 * 清空待注入上下文（缺省清空全部，测试/会话销毁用）
 *
 * @param scopeKey 作用域键；缺省清空全部
 */
export function clearHookAdditionalContext(scopeKey?: string): void {
  if (scopeKey) {
    pendingHookContexts.delete(scopeKey);
    return;
  }
  pendingHookContexts.clear();
}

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
