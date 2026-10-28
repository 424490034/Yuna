/**
 * IDE 对话线程事件总线：无 UI 渠道按线程订阅轮次事件。
 *
 * 事件先通知线程订阅者，再经 pushIdeChatEvent 推送窗口；
 * 订阅者异常不影响窗口推送，取消订阅后不再收到事件。
 */

/** 线程事件订阅者 */
export type IdeChatThreadEventSink = (payload: unknown) => void;

/** 线程订阅表（threadId → 订阅者集合） */
const threadEventSinks = new Map<string, Set<IdeChatThreadEventSink>>();

/**
 * 订阅线程事件
 * @param threadId 线程 id（空白值返回空取消函数）
 * @param sink 事件回调
 * @returns 取消订阅函数（幂等）
 */
export function subscribeIdeChatThreadEvents(
  threadId: string,
  sink: IdeChatThreadEventSink,
): () => void {
  const key = threadId.trim();
  if (!key) {
    return () => undefined;
  }
  const existing = threadEventSinks.get(key);
  const sinks = existing ?? new Set<IdeChatThreadEventSink>();
  if (!existing) {
    threadEventSinks.set(key, sinks);
  }
  sinks.add(sink);
  return () => {
    const current = threadEventSinks.get(key);
    if (!current) {
      return;
    }
    current.delete(sink);
    if (current.size === 0) {
      threadEventSinks.delete(key);
    }
  };
}

/**
 * 派发线程事件到订阅者（快照遍历，单个订阅者异常吞掉）
 * @param threadId 线程 id
 * @param payload 事件载荷
 */
export function emitIdeChatThreadEvent(threadId: string, payload: unknown): void {
  const sinks = threadEventSinks.get(threadId);
  if (!sinks || sinks.size === 0) {
    return;
  }
  for (const sink of Array.from(sinks)) {
    try {
      sink(payload);
    } catch {
      // info 订阅者异常仅影响自身，窗口推送与其它订阅者继续
    }
  }
}
