// info streamDispatchCoordinator — pub-sub 流调度协调器
// info 将 ChatTransport.sendMessages() 的 Promise 结果通过订阅模式分发给多个消费者
// info 使用 ChatTransport<YuanUIMessage> 作为泛型参数，YuanUIMessage 继承 UIMessage（零断言）

import type { ChatTransport, UIMessageChunk } from 'ai';
import type { YuanUIMessage } from '../types/message';

// info sendMessages 的 options 参数类型
type SendMessagesOptions = Parameters<ChatTransport<YuanUIMessage>['sendMessages']>[0];

// info dispatch 结果
export type StreamDispatchResult =
  | { ok: true; chatId: string }
  | { ok: false; chatId: string; error: Error };

// info 订阅回调类型
export type StreamDispatchListener = (result: StreamDispatchResult) => void;

// info 流调度协调器单例
class StreamDispatchCoordinator {
  // info 订阅者映射（chatId → listener set）
  private listeners: Map<string, Set<StreamDispatchListener>> = new Map();

  // info 活跃的流映射（chatId → ReadableStream）
  private activeStreams: Map<string, ReadableStream<UIMessageChunk>> = new Map();

  // info 发送流请求，自动通知所有订阅者结果
  async dispatch(
    chatId: string,
    transport: ChatTransport<YuanUIMessage>,
    options: SendMessagesOptions,
  ): Promise<void> {
    try {
      const stream = await transport.sendMessages(options);
      this.activeStreams.set(chatId, stream);

      // info 监听流结束/错误
      const reader = stream.getReader();
      const cleanup = (): void => {
        reader.releaseLock();
        this.activeStreams.delete(chatId);
      };

      try {
        // info 读取直到流结束（实际消费者在其他地方读取）
        let reading = true;
        while (reading) {
          const { done } = await reader.read();
          if (done) {
            reading = false;
            break;
          }
        }
        this.notify(chatId, { ok: true, chatId });
      } catch (error) {
        this.notify(chatId, {
          ok: false,
          chatId,
          error: error instanceof Error ? error : new Error(String(error)),
        });
      } finally {
        cleanup();
      }
    } catch (error) {
      this.notify(chatId, {
        ok: false,
        chatId,
        error: error instanceof Error ? error : new Error(String(error)),
      });
    }
  }

  // info 获取活跃的流（如果存在）
  getActiveStream(chatId: string): ReadableStream<UIMessageChunk> | undefined {
    return this.activeStreams.get(chatId);
  }

  // info 订阅 topic 的 dispatch 结果，返回取消订阅函数
  subscribe(chatId: string, listener: StreamDispatchListener): () => void {
    let set = this.listeners.get(chatId);
    if (!set) {
      set = new Set();
      this.listeners.set(chatId, set);
    }
    set.add(listener);

    // info 返回取消订阅函数
    return (): void => {
      const currentSet = this.listeners.get(chatId);
      if (currentSet) {
        currentSet.delete(listener);
        if (currentSet.size === 0) {
          this.listeners.delete(chatId);
        }
      }
    };
  }

  // info 通知所有订阅者
  private notify(chatId: string, result: StreamDispatchResult): void {
    const set = this.listeners.get(chatId);
    if (set) {
      for (const listener of set) {
        try {
          listener(result);
        } catch {
          // info 隔离 listener 异常，防止一个崩溃影响其他
        }
      }
    }
  }
}

// info 全局单例
let coordinatorInstance: StreamDispatchCoordinator | null = null;

// info 获取调度协调器单例
export function getStreamDispatchCoordinator(): StreamDispatchCoordinator {
  if (!coordinatorInstance) {
    coordinatorInstance = new StreamDispatchCoordinator();
  }
  return coordinatorInstance;
}

// info 重置单例（仅测试用）
export function resetStreamDispatchCoordinator(): void {
  coordinatorInstance = null;
}
