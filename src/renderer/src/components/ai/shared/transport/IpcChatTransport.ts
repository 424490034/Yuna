// info IpcChatTransport — ChatTransport 实现（基于 nodeServer + IPC 事件）
// info 实现 ai 包的 ChatTransport 接口，通过 nodeServer POST 发起流 + IPC 事件接收 chunk
// info 参考 cherry-studio 的 IpcChatTransport，适配 yuan-platform 的 nodeServer + preload IPC 架构

import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai';
import axios from 'axios';
import { NodeIPCServerUrl } from '../../../../consts/request';
import { getServePort } from '../../../../../setupAxios';

// info sendMessages 的 options 类型
type SendMessagesOptions = Parameters<
  ChatTransport<UIMessage>['sendMessages']
>[0];

// info reconnectToStream 的 options 类型
type ReconnectOptions = Parameters<
  ChatTransport<UIMessage>['reconnectToStream']
>[0];

// info IPC 通道名
const CHUNK_CHANNEL = 'edge-ai-stream:chunk';
const DONE_CHANNEL = 'edge-ai-stream:done';
const ERROR_CHANNEL = 'edge-ai-stream:error';

// info 获取 nodeServer base URL
function getBaseUrl(): string {
  const port = getServePort();
  return `http://localhost:${port}/api`;
}

// info IpcChatTransport — 基于 IPC 的 ChatTransport 实现
export class IpcChatTransport implements ChatTransport<UIMessage> {
  // info 活跃的 AbortController 映射（chatId → controller）
  private activeControllers: Map<string, AbortController> = new Map();

  // info 发送消息 → POST nodeServer 开始流 + 订阅 IPC chunk 事件 → 返回 ReadableStream
  async sendMessages(
    options: SendMessagesOptions,
  ): Promise<ReadableStream<UIMessageChunk>> {
    const { chatId, messages, abortSignal, body } = options;

    // info 创建 AbortController
    const controller = new AbortController();
    this.activeControllers.set(chatId, controller);

    // info 关联外部 abortSignal
    if (abortSignal) {
      if (abortSignal.aborted) {
        controller.abort();
      } else {
        abortSignal.addEventListener('abort', () => controller.abort(), {
          once: true,
        });
      }
    }

    // info 提取最后一条用户消息文本（UIMessage 内容在 parts 中）
    const lastMessage = messages[messages.length - 1];
    const lastMessageText =
      lastMessage?.parts
        ?.filter((p): p is { type: 'text'; text: string } => p.type === 'text')
        .map((p) => p.text)
        .join('') ?? '';
    const messageContent = lastMessageText || '';

    try {
      // info POST 到 nodeServer 启动流
      const baseUrl = getBaseUrl();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = await axios.post(
        `${baseUrl}${NodeIPCServerUrl.EdgeAIChatStream}`,
        {
          message: messageContent,
          conversationId: chatId,
          modelId: (body as Record<string, unknown> | undefined)?.modelId as
            | string
            | undefined,
          ...(body as Record<string, unknown> | undefined),
        },
        { signal: controller.signal },
      );

      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
      const topicId: string = result.data?.data?.topicId ?? chatId;

      // info 构建 IPC 事件驱动的 ReadableStream
      return this.buildIpcStream(topicId, chatId);
    } catch (error) {
      this.activeControllers.delete(chatId);
      if (error instanceof DOMException && error.name === 'AbortError') {
        return new ReadableStream<UIMessageChunk>({
          start(ctrl) {
            ctrl.close();
          },
        });
      }
      throw error;
    }
  }

  // info 重连到进行中的流（暂不支持）
  async reconnectToStream(
    _options: ReconnectOptions,
  ): Promise<ReadableStream<UIMessageChunk> | null> {
    return null;
  }

  // info 中止流
  abort(chatId: string): void {
    const baseUrl = getBaseUrl();
    // info 通知服务端 abort
    void axios
      .post(`${baseUrl}${NodeIPCServerUrl.EdgeAIChatAbort}`, {
        topicId: chatId,
      })
      .catch(() => {
        /* 静默忽略 */
      });

    // info 中止本地 controller
    const controller = this.activeControllers.get(chatId);
    if (controller) {
      controller.abort();
      this.activeControllers.delete(chatId);
    }
  }

  // info 基于 IPC 事件构建 ReadableStream<UIMessageChunk>
  private buildIpcStream(
    topicId: string,
    chatId: string,
  ): ReadableStream<UIMessageChunk> {
    // info 引用 activeControllers 在 ReadableStream 内部使用
    const activeControllers = this.activeControllers;

    return new ReadableStream<UIMessageChunk>({
      start(controller) {
        // info 订阅 IPC chunk 事件
        const unsubChunk = window.electron?.ipcRenderer?.on(
          CHUNK_CHANNEL,
          (data: unknown) => {
            try {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const payload = data as { topicId: string; chunk: any };
              if (payload.topicId !== topicId) return;
              // info 将 chunk 转为 UIMessageChunk 格式
              controller.enqueue(payload.chunk as unknown as UIMessageChunk);
            } catch {
              // info 解析失败跳过
            }
          },
        );

        // info 订阅 IPC done 事件
        const unsubDone = window.electron?.ipcRenderer?.on(
          DONE_CHANNEL,
          (data: unknown) => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const payload = data as { topicId?: string; executionId?: string };
            if (payload.topicId !== topicId) return;
            controller.close();
            unsubChunk?.();
            unsubDone?.();
            unsubError?.();
            activeControllers.delete(chatId);
          },
        );

        // info 订阅 IPC error 事件
        const unsubError = window.electron?.ipcRenderer?.on(
          ERROR_CHANNEL,
          (data: unknown) => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const payload = data as {
              topicId?: string;
              error?: { message?: string };
            };
            if (payload.topicId !== topicId) return;
            const errMsg = payload.error?.message ?? '流错误';
            controller.error(new Error(errMsg));
            unsubChunk?.();
            unsubDone?.();
            unsubError?.();
            activeControllers.delete(chatId);
          },
        );

        // info 监听 abort 信号
        const activeCtl = activeControllers.get(chatId);
        if (activeCtl) {
          activeCtl.signal.addEventListener(
            'abort',
            () => {
              unsubChunk?.();
              unsubDone?.();
              unsubError?.();
              activeControllers.delete(chatId);
            },
            { once: true },
          );
        }
      },
    });
  }
}
