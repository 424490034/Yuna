// info 语音讨论进程内事件总线：会话核心经 publish 广播 DiscussionEvent，SSE 端点经 subscribe 订阅
// info 模块级单例，主进程内单通道广播；publish 同步遍历监听器，单监听器异常不中断其他
import type { DiscussionEvent } from '../../../../../../shared/ide/discussionSettings';

// info 监听器签名：收到一个 SSE 事件即调用一次
type DiscussionEventListener = (evt: DiscussionEvent) => void;

// info 存放活跃监听器的集合（退订即删除）
const listeners = new Set<DiscussionEventListener>();

// info 同步广播事件到所有监听器；单个监听器异常被吞掉不中断其余
function publish(evt: DiscussionEvent): void {
  for (const listener of [...listeners]) {
    try {
      listener(evt);
    } catch {
      // info 单监听器异常不影响其他监听器
    }
  }
}

// info 订阅事件流，返回退订函数（幂等，可重复调用）
function subscribe(listener: DiscussionEventListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// info 当前监听器数量（测试与断开诊断用）
function listenerCount(): number {
  return listeners.size;
}

// info 清空全部监听器（仅测试隔离使用）
function resetListeners(): void {
  listeners.clear();
}

// info 语音讨论事件总线（模块级单例导出）
export const discussionEventBus = {
  subscribe,
  publish,
  listenerCount,
  resetListeners,
};
