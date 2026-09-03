/**
 * @jest-environment jsdom
 */
// info IpcChatTransport 测试
// info 验证统一路由适配：AIStreamOpen/AIStreamAbort、topicId 生成、IPC 事件订阅

// info mock getServePort 返回固定端口
jest.mock('../../../../../../setupAxios', () => ({
  getServePort: jest.fn(() => 13114),
}));

// info mock axios
jest.mock('axios', () => ({
  __esModule: true,
  default: {
    post: jest.fn(),
  },
}));

import axios from 'axios';
import { IpcChatTransport } from '../IpcChatTransport';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import type { UIMessage } from 'ai';

// info mock ipcRenderer - 保存注册的回调并提供触发方法
const mockIpcListeners: Map<string, Array<(data: unknown) => void>> = new Map();

const mockIpcRenderer = {
  on: jest.fn((channel: string, callback: (data: unknown) => void) => {
    if (!mockIpcListeners.has(channel)) {
      mockIpcListeners.set(channel, []);
    }
    mockIpcListeners.get(channel)!.push(callback);
    // info 返回 unsubscribe 函数
    return jest.fn(() => {
      const arr = mockIpcListeners.get(channel);
      if (arr) {
        const idx = arr.indexOf(callback);
        if (idx >= 0) arr.splice(idx, 1);
      }
    });
  }),
};

// info 触发 IPC 事件到指定通道的所有监听器
function emitIpcEvent(channel: string, data: unknown): void {
  const callbacks = mockIpcListeners.get(channel) ?? [];
  for (const cb of [...callbacks]) {
    cb(data);
  }
}

// info 构造 UIMessage 消息
function buildUserMessage(text: string): UIMessage {
  return {
    id: 'msg-1',
    role: 'user',
    parts: [{ type: 'text', text }],
  } as unknown as UIMessage;
}

// info 构造 AIStreamOpen 成功响应
function buildOpenResponse(topicId: string): {
  data: { data: { topicId: string; mode: string; executionIds: string[] } };
} {
  return {
    data: {
      data: {
        topicId,
        mode: 'started',
        executionIds: ['exec-1'],
      },
    },
  };
}

// info 读取 ReadableStream 中的所有 chunk
async function readAllChunks(
  stream: ReadableStream<unknown>,
): Promise<unknown[]> {
  const reader = stream.getReader();
  const chunks: unknown[] = [];
  // info 循环读取直到 done
  let reading = true;
  while (reading) {
    const { done, value } = await reader.read();
    if (done) {
      reading = false;
    } else {
      chunks.push(value);
    }
  }
  return chunks;
}

// info 读取 ReadableStream 直到出错
async function readStreamUntilError(
  stream: ReadableStream<unknown>,
): Promise<Error> {
  const reader = stream.getReader();
  try {
    // info 持续读取直到出错或 done
    let reading = true;
    while (reading) {
      const { done } = await reader.read();
      if (done) {
        reading = false;
      }
    }
  } catch (e) {
    return e as Error;
  }
  return new Error('expected error');
}

describe('IpcChatTransport', () => {
  let transport: IpcChatTransport;

  beforeEach(() => {
    jest.clearAllMocks();
    mockIpcListeners.clear();
    transport = new IpcChatTransport();
    // info 注入 mock ipcRenderer
    (window as unknown as { electron: unknown }).electron = {
      ipcRenderer: mockIpcRenderer,
    };
  });

  describe('sendMessages - 统一路由', () => {
    it('POST 到 AIStreamOpen 而非 EdgeAIChatStream', async () => {
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('edge:chat-1'),
      );

      await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hello')],
        body: {},
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      // info 验证 POST URL 包含 AIStreamOpen 路径
      const callUrl = (axios.post as jest.Mock).mock.calls[0][0] as string;
      expect(callUrl).toContain(NodeIPCServerUrl.AIStreamOpen);
      expect(callUrl).not.toContain(NodeIPCServerUrl.EdgeAIChatStream);
    });

    it('请求体符合 UnifiedStreamChatRequest 结构', async () => {
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('edge:chat-1'),
      );

      await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hello world')],
        body: { modelId: 'gpt-4' },
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      // info 验证请求体结构
      const requestBody = (axios.post as jest.Mock).mock.calls[0][1] as {
        topicId: string;
        userMessage: string;
        trigger: string;
        edgeParams?: Record<string, unknown>;
      };
      expect(requestBody.topicId).toBe('edge:chat-1');
      expect(requestBody.userMessage).toBe('hello world');
      expect(requestBody.trigger).toBe('submit-message');
    });

    it('Edge AI 模式 topicId 为 edge:<chatId> 并透传 conversationId/modelId 到 edgeParams', async () => {
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('edge:chat-1'),
      );

      await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hi')],
        body: { modelId: 'gpt-4', edgeParams: { skillFilter: ['s1'] } },
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      const requestBody = (axios.post as jest.Mock).mock.calls[0][1] as {
        topicId: string;
        edgeParams?: Record<string, unknown>;
        agentSessionParams?: unknown;
      };
      // info topicId 为 edge: 前缀
      expect(requestBody.topicId).toBe('edge:chat-1');
      // info edgeParams 含 conversationId 和 modelId
      expect(requestBody.edgeParams).toEqual(
        expect.objectContaining({
          conversationId: 'chat-1',
          modelId: 'gpt-4',
          skillFilter: ['s1'],
        }),
      );
      // info 不应设置 agentSessionParams
      expect(requestBody.agentSessionParams).toBeUndefined();
    })

    it('Agent Session 模式 topicId 为 agent-session:<sessionId> 并透传 agentSessionParams', async () => {
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('agent-session:session-abc'),
      );

      await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hi')],
        body: {
          agentSessionParams: {
            agentId: 'agent-1',
            agentType: 'claudeCode',
            sessionId: 'session-abc',
          },
        },
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      const requestBody = (axios.post as jest.Mock).mock.calls[0][1] as {
        topicId: string;
        agentSessionParams?: { agentId: string; agentType: string };
        edgeParams?: unknown;
      };
      // info topicId 为 agent-session: 前缀
      expect(requestBody.topicId).toBe('agent-session:session-abc');
      // info agentSessionParams 透传 agentId/agentType（不含 sessionId）
      expect(requestBody.agentSessionParams).toEqual({
        agentId: 'agent-1',
        agentType: 'claudeCode',
      });
      // info Agent Session 模式不应设置 edgeParams
      expect(requestBody.edgeParams).toBeUndefined();
    });

    // 测试用例: trigger 透传（regenerate-message + parentAnchorId 组合，迁移 D5）
    it('trigger 与 parentAnchorId 透传到请求体（重生成语义）', async () => {
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('edge:chat-1'),
      );

      await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('regen')],
        body: {
          parentAnchorId: 'anchor-1',
          trigger: 'regenerate-message',
        },
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      const requestBody = (axios.post as jest.Mock).mock.calls[0][1] as {
        trigger: string;
        parentAnchorId?: string;
      };
      expect(requestBody.trigger).toBe('regenerate-message');
      expect(requestBody.parentAnchorId).toBe('anchor-1');
    });

    it('reasoningEffort 透传到请求体', async () => {
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('edge:chat-1'),
      );

      await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hi')],
        body: { reasoningEffort: 'high' },
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      const requestBody = (axios.post as jest.Mock).mock.calls[0][1] as {
        reasoningEffort?: string;
      };
      expect(requestBody.reasoningEffort).toBe('high');
    });

    it('从响应中提取 topicId 用于 IPC 事件过滤', async () => {
      // info 主进程返回的 topicId 与请求不同
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('edge:resolved-topic'),
      );

      await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hi')],
        body: {},
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      // info 应订阅 IPC 事件（chunk 通道）
      expect(mockIpcRenderer.on).toHaveBeenCalledWith(
        'edge-ai-stream:chunk',
        expect.any(Function),
      );
    });
  })

  describe('sendMessages - IPC 事件订阅', () => {
    it('收到匹配 topicId 的 chunk 事件时 enqueue 到 stream', async () => {
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('edge:chat-1'),
      );

      const stream = await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hi')],
        body: {},
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      // info 准备读取 stream（异步）
      const readPromise = readAllChunks(stream);

      // info 触发 chunk 事件（匹配 topicId）
      emitIpcEvent('edge-ai-stream:chunk', {
        topicId: 'edge:chat-1',
        chunk: { type: 'text-delta', id: 't1', delta: 'hello' },
      });
      // info 触发 done 事件结束流
      emitIpcEvent('edge-ai-stream:done', { topicId: 'edge:chat-1' });

      const chunks = await readPromise;
      expect(chunks).toHaveLength(1);
      expect(chunks[0]).toEqual({
        type: 'text-delta',
        id: 't1',
        delta: 'hello',
      });
    });

    it('忽略不匹配 topicId 的 chunk 事件', async () => {
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('edge:chat-1'),
      );

      const stream = await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hi')],
        body: {},
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      const readPromise = readAllChunks(stream);

      // info 触发不匹配 topicId 的 chunk 事件（应被忽略）
      emitIpcEvent('edge-ai-stream:chunk', {
        topicId: 'edge:other-chat',
        chunk: { type: 'text-delta', id: 't1', delta: 'ignored' },
      });
      // info 触发匹配的 done 事件结束流
      emitIpcEvent('edge-ai-stream:done', { topicId: 'edge:chat-1' });

      const chunks = await readPromise;
      expect(chunks).toHaveLength(0);
    });

    it('收到 done 事件时关闭 stream', async () => {
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('edge:chat-1'),
      );

      const stream = await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hi')],
        body: {},
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      const readPromise = readAllChunks(stream);

      // info 触发 done 事件
      emitIpcEvent('edge-ai-stream:done', { topicId: 'edge:chat-1' });

      const chunks = await readPromise;
      expect(chunks).toHaveLength(0);
    });

    it('收到 error 事件时 error 化 stream', async () => {
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('edge:chat-1'),
      );

      const stream = await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hi')],
        body: {},
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      const errorPromise = readStreamUntilError(stream);

      // info 触发 error 事件
      emitIpcEvent('edge-ai-stream:error', {
        topicId: 'edge:chat-1',
        error: { message: 'stream failed' },
      });

      const err = await errorPromise;
      expect(err.message).toBe('stream failed');
    });

    it('error 事件无 message 时使用默认错误信息', async () => {
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('edge:chat-1'),
      );

      const stream = await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hi')],
        body: {},
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      const errorPromise = readStreamUntilError(stream);

      // info 触发 error 事件（无 message 字段）
      emitIpcEvent('edge-ai-stream:error', { topicId: 'edge:chat-1' });

      const err = await errorPromise;
      expect(err.message).toBe('流错误');
    });
  });

  describe('sendMessages - abort 处理', () => {
    it('AbortError 时返回空 ReadableStream', async () => {
      const abortError = new DOMException('aborted', 'AbortError');
      (axios.post as jest.Mock).mockRejectedValue(abortError);

      const stream = await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hi')],
        body: {},
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      // info 应返回已关闭的 stream（无 chunk）
      const chunks = await readAllChunks(stream);
      expect(chunks).toHaveLength(0);
    });

    it('非 AbortError 时抛出异常', async () => {
      (axios.post as jest.Mock).mockRejectedValue(
        new Error('network error'),
      );

      await expect(
        transport.sendMessages({
          chatId: 'chat-1',
          messages: [buildUserMessage('hi')],
          body: {},
        } as unknown as Parameters<typeof transport.sendMessages>[0]),
      ).rejects.toThrow('network error');
    });

    it('外部 abortSignal 已 aborted 时直接 abort controller', async () => {
      const abortError = new DOMException('aborted', 'AbortError');
      (axios.post as jest.Mock).mockRejectedValue(abortError);

      const controller = new AbortController();
      controller.abort();

      const stream = await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hi')],
        body: {},
        abortSignal: controller.signal,
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      const chunks = await readAllChunks(stream);
      expect(chunks).toHaveLength(0);
    });
  });

  describe('abort - 统一路由', () => {
    it('POST 到 AIStreamAbort 而非 EdgeAIChatAbort', () => {
      (axios.post as jest.Mock).mockResolvedValue({ data: { ok: true } });

      transport.abort('chat-1');

      const callUrl = (axios.post as jest.Mock).mock.calls[0][0] as string;
      expect(callUrl).toContain(NodeIPCServerUrl.AIStreamAbort);
      expect(callUrl).not.toContain(NodeIPCServerUrl.EdgeAIChatAbort);
    });

    it('使用 chatId -> topicId 映射发送 abort 请求', async () => {
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('edge:chat-1'),
      );

      // info 先 sendMessages 建立映射
      await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hi')],
        body: {},
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      (axios.post as jest.Mock).mockClear();
      (axios.post as jest.Mock).mockResolvedValue({ data: { ok: true } });

      // info 再 abort
      transport.abort('chat-1');

      const abortBody = (axios.post as jest.Mock).mock.calls[0][1] as {
        topicId: string;
      };
      // info 应使用映射后的 topicId 而非原始 chatId
      expect(abortBody.topicId).toBe('edge:chat-1');
    });

    it('Agent Session 模式 abort 使用 agent-session: 前缀的 topicId', async () => {
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('agent-session:session-abc'),
      );

      // info Agent Session 模式 sendMessages
      await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hi')],
        body: {
          agentSessionParams: {
            agentId: 'agent-1',
            agentType: 'claudeCode',
            sessionId: 'session-abc',
          },
        },
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      (axios.post as jest.Mock).mockClear();
      (axios.post as jest.Mock).mockResolvedValue({ data: { ok: true } });

      transport.abort('chat-1');

      const abortBody = (axios.post as jest.Mock).mock.calls[0][1] as {
        topicId: string;
      };
      expect(abortBody.topicId).toBe('agent-session:session-abc');
    });

    it('未建立映射时 abort 使用 chatId 作为 topicId fallback', () => {
      (axios.post as jest.Mock).mockResolvedValue({ data: { ok: true } });

      // info 直接 abort（未先 sendMessages）
      transport.abort('chat-unknown');

      const abortBody = (axios.post as jest.Mock).mock.calls[0][1] as {
        topicId: string;
      };
      expect(abortBody.topicId).toBe('chat-unknown');
    });

    it('abort 后清理 activeControllers 和 chatTopicMap', async () => {
      (axios.post as jest.Mock).mockResolvedValue(
        buildOpenResponse('edge:chat-1'),
      );

      await transport.sendMessages({
        chatId: 'chat-1',
        messages: [buildUserMessage('hi')],
        body: {},
      } as unknown as Parameters<typeof transport.sendMessages>[0]);

      // info 再次 abort 不应抛错（映射已清理，走 fallback）
      (axios.post as jest.Mock).mockClear();
      (axios.post as jest.Mock).mockResolvedValue({ data: { ok: true } });

      transport.abort('chat-1');
      (axios.post as jest.Mock).mockClear();
      (axios.post as jest.Mock).mockResolvedValue({ data: { ok: true } });

      // info 再次 abort 同一 chatId（映射已不存在，使用 fallback）
      transport.abort('chat-1');

      const abortBody = (axios.post as jest.Mock).mock.calls[0][1] as {
        topicId: string;
      };
      expect(abortBody.topicId).toBe('chat-1');
    });
  });

  describe('reconnectToStream', () => {
    it('返回 null（暂不支持重连）', async () => {
      const result = await transport.reconnectToStream(
        {} as unknown as Parameters<typeof transport.reconnectToStream>[0],
      );
      expect(result).toBeNull();
    });
  });
});
