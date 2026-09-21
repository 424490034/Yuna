// info SSEChatTransport — ChatTransport 实现（基于 nodeServer SSE）
// info 实现 ai 包的 ChatTransport 接口，通过 fetch + ReadableStream 接收 SSE 事件流
// info 使用 ChatTransport<YuanUIMessage> 作为泛型参数，YuanUIMessage 继承 UIMessage（零断言）

import type { ChatTransport, UIMessageChunk } from 'ai';
import { parseSSEStream } from './EventSourceStream';
import type { YuanUIMessage } from '../types/message';

// info sendMessages 的 options 类型（在 ChatTransport<YuanUIMessage> 接口基础上扩展）
interface SendMessagesOptions {
  messages: YuanUIMessage[];
  chatId: string;
  trigger: string;
  body?: object;
  headers?: Record<string, string> | Headers;
  abortSignal?: AbortSignal;
  parentAnchorId?: string;
}

// info reconnectToStream 的 options 类型
type ReconnectOptions = Parameters<ChatTransport<YuanUIMessage>['reconnectToStream']>[0];

// info SSE 端点配置
interface SSETransportConfig {
  // info 流式端点 URL（默认 /api/edge/ai/chat/stream）
  streamEndpoint: string;
  // info 中止端点 URL（默认 /api/edge/ai/chat/abort）
  abortEndpoint: string;
}

/**
 * SSEChatTransport — 实现 ai 包的 ChatTransport 接口。
 *
 * 通过 fetch POST 到 nodeServer SSE 端点，将 Response.body 解析为
 * UIMessageChunk 流，支持 abort 中断和 reconnectToStream 重连。
 *
 * 使用 ChatTransport<YuanUIMessage> 作为泛型参数。YuanUIMessage
 * 继承 ai SDK 的 UIMessage，无需 as 断言即可传递。
 */
export class SSEChatTransport implements ChatTransport<YuanUIMessage> {
  // info 端点配置
  private config: SSETransportConfig;

  // info 活跃的 AbortController 映射（chatId → controller）
  private activeControllers: Map<string, AbortController> = new Map();

  constructor(config?: Partial<SSETransportConfig>) {
    this.config = {
      streamEndpoint: config?.streamEndpoint ?? '/api/edge/ai/chat/stream',
      abortEndpoint: config?.abortEndpoint ?? '/api/edge/ai/chat/abort',
    };
  }

  // info 发送消息 → 通过 fetch 发起 SSE 流请求，返回 ReadableStream<UIMessageChunk>
  async sendMessages(
    options: SendMessagesOptions,
  ): Promise<ReadableStream<UIMessageChunk>> {
    const { trigger, chatId, messages, abortSignal, body, headers, parentAnchorId } = options;

    // info 构造 SSE 端点 URL
    const url = `${this.config.streamEndpoint}?chatId=${encodeURIComponent(chatId)}&trigger=${encodeURIComponent(trigger)}`;

    // info 合并或创建 AbortController
    const controller = new AbortController();
    this.activeControllers.set(chatId, controller);

    // info 如果外部传入 abortSignal，关联到内部 controller
    if (abortSignal) {
      if (abortSignal.aborted) {
        controller.abort();
      } else {
        abortSignal.addEventListener('abort', () => controller.abort(), {
          once: true,
        });
      }
    }

    try {
      // info 发起 fetch 请求
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          ...(headers as Record<string, string>),
        },
        body: JSON.stringify({ messages, ...body, parentAnchorId }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error(`SSE connect failed: ${response.status}`);
      }

      // info 将 Response.body 解析为 UIMessageChunk 流
      const stream = parseSSEStream(response.body, controller.signal);

      // info 返回包装流，完成/出错时清理 controller
      return this.wrapStream(chatId, stream);
    } catch (error) {
      this.activeControllers.delete(chatId);
      // info 如果是 abort 导致的错误，返回空流
      if (error instanceof DOMException && error.name === 'AbortError') {
        const emptyStream = new ReadableStream<UIMessageChunk>({
          start(ctrl) {
            ctrl.close();
          },
        });
        return emptyStream;
      }
      throw error;
    }
  }

  // info 重连到进行中的流
  async reconnectToStream(
    _options: ReconnectOptions,
  ): Promise<ReadableStream<UIMessageChunk> | null> {
    // info 当前暂不支持 SSE 重连
    return null;
  }

  // info 中止指定 chatId 的流
  abort(chatId: string): void {
    // info 通过独立 POST 请求通知服务端 abort
    void fetch(this.config.abortEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId }),
    }).catch(() => {
      // info 静默忽略 abort 端点错误
    });

    // info 中止本地 controller
    const controller = this.activeControllers.get(chatId);
    if (controller) {
      controller.abort();
      this.activeControllers.delete(chatId);
    }
  }

  // info 包装流 — 在完成/出错时清理 controller 映射
  private wrapStream(
    chatId: string,
    source: ReadableStream<UIMessageChunk>,
  ): ReadableStream<UIMessageChunk> {
    // info 提取 activeControllers 引用，避免 ReadableStream start 回调中 this 类型问题
    const activeControllers = this.activeControllers;
    return new ReadableStream<UIMessageChunk>({
      async start(controller) {
        const reader = source.getReader();
        try {
          let reading = true;
          while (reading) {
            const { done, value } = await reader.read();
            if (done) {
              reading = false;
              break;
            }
            controller.enqueue(value);
          }
          controller.close();
        } catch (error) {
          controller.error(error);
          throw error;
        } finally {
          reader.releaseLock();
          activeControllers.delete(chatId);
        }
      },
    });
  }
}
