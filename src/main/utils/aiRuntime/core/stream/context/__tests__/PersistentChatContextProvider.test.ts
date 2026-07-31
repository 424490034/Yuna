/**
 * @jest-environment node
 */
// info PersistentChatContextProvider 测试
// info 验证持久化聊天上下文提供器的四个分支：submit / steer-enqueue / continue / steer-continuation

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock PersistenceListener - 避免实际实例化和 checkpoint 定时器副作用
jest.mock('../../../session/PersistenceListener', () => ({
  PersistenceListener: jest.fn().mockImplementation(
    (backend: unknown, id: string, _options?: unknown) => ({
      id: id || 'mock-persistence-listener',
      kind: 'persistence' as const,
      createPlaceholder: jest.fn().mockResolvedValue('mock-placeholder-id'),
      onChunk: jest.fn(),
      onDone: jest.fn(),
      onPaused: jest.fn(),
      onError: jest.fn(),
      isAlive: jest.fn(() => true),
      dispose: jest.fn(),
    }),
  ),
}));

import { PersistentChatContextProvider } from '../PersistentChatContextProvider';
import type { PersistentChatContextProviderDeps, StartStreamParams, StartStreamResult } from '../PersistentChatContextProvider';
import type { PersistenceBackend } from '../../../session/PersistenceBackend';
import type { PersistentMessage } from '../../../session/types';
import type { StreamListener } from '../../types';
import type { UnifiedStreamRequest } from '../ChatContextProvider';

// info 创建 mock PersistenceBackend
function createMockBackend(): jest.Mocked<PersistenceBackend> {
  const messages = new Map<string, PersistentMessage>();
  let idCounter = 0;

  return {
    createTopic: jest.fn().mockResolvedValue({ id: 'topic-1' }),
    getTopic: jest.fn().mockResolvedValue(null),
    listTopics: jest.fn().mockResolvedValue([]),
    updateTopic: jest.fn().mockResolvedValue(undefined),
    deleteTopic: jest.fn().mockResolvedValue(undefined),
    createMessage: jest.fn(async (msg) => {
      const id = `msg-${++idCounter}`;
      const newMsg: PersistentMessage = {
        ...msg,
        id,
        createdAt: Date.now(),
      };
      messages.set(id, newMsg);
      return newMsg;
    }),
    updateMessage: jest.fn(async (messageId, patch) => {
      const msg = messages.get(messageId);
      if (msg) Object.assign(msg, patch);
    }),
    getMessage: jest.fn(async (messageId) => messages.get(messageId) ?? null),
    deleteMessage: jest.fn().mockResolvedValue(undefined),
    listMessages: jest.fn(async (topicId) => {
      const result: PersistentMessage[] = [];
      for (const msg of messages.values()) {
        if (msg.topicId === topicId) result.push(msg);
      }
      return result.sort((a, b) => a.createdAt - b.createdAt);
    }),
    findPendingMessages: jest.fn().mockResolvedValue([]),
    markMessagesError: jest.fn().mockResolvedValue(undefined),
    createSibling: jest.fn().mockResolvedValue({ id: 'sibling-1' }),
    setActiveBranch: jest.fn().mockResolvedValue([]),
    listMessagesBySiblingsGroupId: jest.fn().mockResolvedValue([]),
  };
}

// info 创建 mock startStreamFactory
function createMockStartStreamFactory(): jest.Mock<StartStreamResult, [StartStreamParams]> {
  return jest.fn((_params: StartStreamParams): StartStreamResult => ({
    start: jest.fn().mockResolvedValue(undefined),
    abortController: new AbortController(),
  }));
}

// info 创建 mock subscriber
function createSubscriber(): StreamListener {
  return {
    id: 'sub-1',
    kind: 'ipc',
    onChunk: jest.fn(),
    onDone: jest.fn(),
    onPaused: jest.fn(),
    onError: jest.fn(),
    isAlive: jest.fn(() => true),
  };
}

// info 创建 Provider 依赖
function createDeps(overrides: Partial<PersistentChatContextProviderDeps> = {}): PersistentChatContextProviderDeps {
  return {
    backend: createMockBackend(),
    startStreamFactory: createMockStartStreamFactory(),
    defaultModelId: 'default-test-model',
    ...overrides,
  };
}

describe('PersistentChatContextProvider', () => {
  let provider: PersistentChatContextProvider;
  let deps: PersistentChatContextProviderDeps;

  beforeEach(() => {
    jest.clearAllMocks();
    deps = createDeps();
    provider = new PersistentChatContextProvider(deps);
  });

  describe('canHandle', () => {
    it('catch-all provider 对任何 topicId 返回 true', () => {
      // info canHandle 是 catch-all 实现，不接收参数
      expect(provider.canHandle()).toBe(true);
    });
  });

  describe('prepareDispatch - submit-message 分支', () => {
    it('创建用户消息和 assistant 占位符', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'topic-1',
        trigger: 'submit-message',
        userMessage: 'hello world',
      };

      const result = await provider.prepareDispatch(subscriber, req, {
        hasLiveStream: false,
      });

      // info 验证创建了用户消息
      expect(deps.backend.createMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          topicId: 'topic-1',
          role: 'user',
          content: 'hello world',
          status: 'complete',
        }),
      );

      // info 验证返回结构
      expect(result.topicId).toBe('topic-1');
      expect(result.models).toHaveLength(1);
      expect(result.isMultiModel).toBe(false);
      expect(result.userMessageId).toBeDefined();
      expect(result.reservedMessages).toHaveLength(2);
      expect(result.siblingsGroupId).toBeDefined();

      // info 验证 listeners 包含 subscriber 和 persistence
      expect(result.listeners).toContain(subscriber);
      expect(result.listeners).toHaveLength(2);

      // info 验证 startStreamFactory 被调用
      expect(deps.startStreamFactory).toHaveBeenCalledWith(
        expect.objectContaining({
          topicId: 'topic-1',
          modelId: 'default-test-model',
        }),
      );
    });

    it('从 edgeParams.modelId 解析模型 ID', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'topic-1',
        trigger: 'submit-message',
        userMessage: 'hello',
        edgeParams: { modelId: 'custom-model' },
      };

      await provider.prepareDispatch(subscriber, req, {
        hasLiveStream: false,
      });

      expect(deps.startStreamFactory).toHaveBeenCalledWith(
        expect.objectContaining({ modelId: 'custom-model' }),
      );
    });

    it('缺少 userMessage 时抛出错误', async () => {
      const subscriber = createSubscriber();
      const req = {
        topicId: 'topic-1',
        trigger: 'submit-message',
      } as UnifiedStreamRequest;

      await expect(
        provider.prepareDispatch(subscriber, req, { hasLiveStream: false }),
      ).rejects.toThrow(/userMessage/);
    });

    it('reservedMessages 包含用户消息和 assistant 占位符', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'topic-1',
        trigger: 'submit-message',
        userMessage: 'test message',
      };

      const result = await provider.prepareDispatch(subscriber, req, {
        hasLiveStream: false,
      });

      const reserved = result.reservedMessages as Array<{ role: string; content: string; status: string }>;
      expect(reserved[0].role).toBe('user');
      expect(reserved[0].content).toBe('test message');
      expect(reserved[0].status).toBe('complete');
      expect(reserved[1].role).toBe('assistant');
      expect(reserved[1].content).toBe('');
      expect(reserved[1].status).toBe('pending');
    });
  });

  describe('prepareDispatch - steer 入队分支', () => {
    it('hasLiveStream=true 时创建 steer 用户消息入队', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'topic-1',
        trigger: 'submit-message',
        userMessage: 'steer message',
      };

      const result = await provider.prepareDispatch(subscriber, req, {
        hasLiveStream: true,
      });

      // info 验证返回 enqueue-only 结构
      expect(result.models).toHaveLength(0);
      expect(result.pendingSteerUserMessageId).toBeDefined();
      expect(result.pendingSteerReasoningEffort).toBeUndefined();
      expect(result.isMultiModel).toBe(false);

      // info 验证创建了 steer 用户消息
      expect(deps.backend.createMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'user',
          content: 'steer message',
          status: 'complete',
        }),
      );

      // info 验证 startStreamFactory 未被调用（enqueue-only 不启动流）
      expect(deps.startStreamFactory).not.toHaveBeenCalled();
    });

    it('steer 入队携带 reasoningEffort', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'topic-1',
        trigger: 'submit-message',
        userMessage: 'steer',
        reasoningEffort: 'high',
      };

      const result = await provider.prepareDispatch(subscriber, req, {
        hasLiveStream: true,
      });

      expect(result.pendingSteerReasoningEffort).toBe('high');
    });
  });

  describe('prepareDispatch - continue-conversation 分支', () => {
    it('缺少 parentAnchorId 时抛出错误', async () => {
      const subscriber = createSubscriber();
      const req = {
        topicId: 'topic-1',
        trigger: 'continue-conversation',
        approvalDecisions: [],
      } as UnifiedStreamRequest;

      await expect(
        provider.prepareDispatch(subscriber, req, { hasLiveStream: false }),
      ).rejects.toThrow(/parentAnchorId/);
    });

    it('锚点消息不存在时抛出错误', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'topic-1',
        trigger: 'continue-conversation',
        parentAnchorId: 'nonexistent',
        approvalDecisions: [],
      };

      (deps.backend.getMessage as jest.Mock).mockResolvedValue(null);

      await expect(
        provider.prepareDispatch(subscriber, req, { hasLiveStream: false }),
      ).rejects.toThrow(/锚点消息不存在/);
    });

    it('锚点非 assistant 消息时抛出错误', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'topic-1',
        trigger: 'continue-conversation',
        parentAnchorId: 'msg-1',
        approvalDecisions: [],
      };

      (deps.backend.getMessage as jest.Mock).mockResolvedValue({
        id: 'msg-1',
        topicId: 'topic-1',
        role: 'user',
        content: 'hello',
        status: 'complete',
        createdAt: Date.now(),
      });

      await expect(
        provider.prepareDispatch(subscriber, req, { hasLiveStream: false }),
      ).rejects.toThrow(/必须是 assistant/);
    });

    it('锚点不属于 topic 时抛出错误', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'topic-1',
        trigger: 'continue-conversation',
        parentAnchorId: 'msg-1',
        approvalDecisions: [],
      };

      (deps.backend.getMessage as jest.Mock).mockResolvedValue({
        id: 'msg-1',
        topicId: 'other-topic',
        role: 'assistant',
        content: '',
        status: 'pending',
        createdAt: Date.now(),
      });

      await expect(
        provider.prepareDispatch(subscriber, req, { hasLiveStream: false }),
      ).rejects.toThrow(/不属于 topic/);
    });

    it('复用 assistant 锚点并应用审批决策', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'topic-1',
        trigger: 'continue-conversation',
        parentAnchorId: 'msg-1',
        approvalDecisions: [
          { toolCallId: 'tool-1', decision: 'approve' },
        ],
      };

      (deps.backend.getMessage as jest.Mock).mockResolvedValue({
        id: 'msg-1',
        topicId: 'topic-1',
        role: 'assistant',
        content: 'partial response',
        parts: [
          { type: 'tool-call', toolCallId: 'tool-1', toolName: 'test', args: {} },
        ],
        status: 'awaiting-approval',
        createdAt: Date.now(),
      });

      const result = await provider.prepareDispatch(subscriber, req, {
        hasLiveStream: false,
      });

      // info 验证更新了锚点状态为 pending
      expect(deps.backend.updateMessage).toHaveBeenCalledWith(
        'msg-1',
        expect.objectContaining({ status: 'pending' }),
      );

      // info 验证返回结构
      expect(result.models).toHaveLength(1);
      expect(result.isMultiModel).toBe(false);
      expect(deps.startStreamFactory).toHaveBeenCalled();
    });
  });

  describe('prepareDispatch - steer-continuation 分支', () => {
    it('缺少 steerUserMessageId 时抛出错误', async () => {
      const subscriber = createSubscriber();
      const req = {
        topicId: 'topic-1',
        trigger: 'steer-continuation',
      } as UnifiedStreamRequest;

      await expect(
        provider.prepareDispatch(subscriber, req, { hasLiveStream: false }),
      ).rejects.toThrow(/steerUserMessageId/);
    });

    it('steer 用户消息不存在时抛出错误', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'topic-1',
        trigger: 'steer-continuation',
        steerUserMessageId: 'nonexistent',
      };

      (deps.backend.getMessage as jest.Mock).mockResolvedValue(null);

      await expect(
        provider.prepareDispatch(subscriber, req, { hasLiveStream: false }),
      ).rejects.toThrow(/用户消息不存在/);
    });

    it('steer 锚点非 user 消息时抛出错误', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'topic-1',
        trigger: 'steer-continuation',
        steerUserMessageId: 'msg-1',
      };

      (deps.backend.getMessage as jest.Mock).mockResolvedValue({
        id: 'msg-1',
        topicId: 'topic-1',
        role: 'assistant',
        content: '',
        status: 'pending',
        createdAt: Date.now(),
      });

      await expect(
        provider.prepareDispatch(subscriber, req, { hasLiveStream: false }),
      ).rejects.toThrow(/必须是 user/);
    });

    it('为 steer 用户消息创建 assistant 占位符', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'topic-1',
        trigger: 'steer-continuation',
        steerUserMessageId: 'msg-1',
        reasoningEffort: 'medium',
      };

      (deps.backend.getMessage as jest.Mock).mockResolvedValue({
        id: 'msg-1',
        topicId: 'topic-1',
        role: 'user',
        content: 'steer question',
        status: 'complete',
        createdAt: Date.now(),
      });

      const result = await provider.prepareDispatch(subscriber, req, {
        hasLiveStream: false,
      });

      // info 验证返回结构
      expect(result.models).toHaveLength(1);
      expect(result.isMultiModel).toBe(false);
      expect(deps.startStreamFactory).toHaveBeenCalledWith(
        expect.objectContaining({
          userMessageId: 'msg-1',
          reasoningEffort: 'medium',
        }),
      );

      // info 验证 reservedMessages 包含 assistant 占位符
      const reserved = result.reservedMessages as Array<{ role: string }>;
      expect(reserved).toHaveLength(1);
      expect(reserved[0].role).toBe('assistant');
    });
  });

  describe('历史消息构建', () => {
    it('buildHistory 过滤 pending 状态的占位符', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'topic-1',
        trigger: 'submit-message',
        userMessage: 'hello',
      };

      // info 预设历史消息（包含 pending 占位符）
      (deps.backend.listMessages as jest.Mock).mockResolvedValue([
        { id: 'm1', topicId: 'topic-1', role: 'user', content: 'q1', status: 'complete', createdAt: 1 },
        { id: 'm2', topicId: 'topic-1', role: 'assistant', content: '', status: 'pending', createdAt: 2 },
        { id: 'm3', topicId: 'topic-1', role: 'assistant', content: 'a1', status: 'complete', createdAt: 3 },
      ]);

      await provider.prepareDispatch(subscriber, req, { hasLiveStream: false });

      // info startStreamFactory 的 history 参数应只包含 complete 消息（2 条）
      expect(deps.startStreamFactory).toHaveBeenCalledWith(
        expect.objectContaining({
          history: expect.arrayContaining([
            expect.objectContaining({ role: 'user', content: 'q1' }),
            expect.objectContaining({ role: 'assistant', content: 'a1' }),
          ]),
        }),
      );
      const call = (deps.startStreamFactory as jest.Mock).mock.calls[0][0];
      expect(call.history).toHaveLength(2);
    });
  });
});
