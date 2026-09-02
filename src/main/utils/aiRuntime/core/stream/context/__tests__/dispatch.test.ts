// info dispatch.test.ts - dispatchStreamRequest 调度函数测试
// info 覆盖 Provider 选择 / hasLiveStream 检测 / prepareDispatch / send 调用 / 错误处理

// info mock logger
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 创建 mock Provider - 使用工厂函数避免变量提升问题
jest.mock('../AgentChatContextProvider', () => ({
  agentChatContextProvider: {
    name: 'agent-session',
    canHandle: jest.fn((topicId: string) =>
      topicId.startsWith('agent-session:'),
    ),
    prepareDispatch: jest.fn(),
  },
}));

jest.mock('../EdgeChatContextProvider', () => ({
  edgeChatContextProvider: {
    name: 'edge',
    canHandle: jest.fn((topicId: string) => !topicId.startsWith('agent-session:')),
    prepareDispatch: jest.fn(),
  },
}));

import { dispatchStreamRequest } from '../dispatch';
import type { SendResult, SendInput } from '../dispatch';
import type { StreamManager } from '../../StreamManager';
import type { StreamListener } from '../../types';
import type { UnifiedStreamRequest } from '../ChatContextProvider';
// info jest.mock hoist 后 import 拿到的是 mock 版本
import { agentChatContextProvider } from '../AgentChatContextProvider';
import { edgeChatContextProvider } from '../EdgeChatContextProvider';

// info mock StreamManager 类型 - 保留 jest.Mock 方法以便断言
type MockStreamManager = StreamManager & {
  hasLiveStream: jest.Mock<boolean, [string]>;
  send: jest.Mock<SendResult, [SendInput]>;
};

// info 获取 mock Provider（已通过 jest.mock 替换为 mock 实现）
const getAgentProvider = () =>
  agentChatContextProvider as unknown as {
    canHandle: jest.Mock;
    prepareDispatch: jest.Mock;
  };

const getEdgeProvider = () =>
  edgeChatContextProvider as unknown as {
    canHandle: jest.Mock;
    prepareDispatch: jest.Mock;
  };

// info 创建 mock StreamManager
const createMockManager = (): MockStreamManager =>
  ({
    hasLiveStream: jest.fn(() => false),
    enqueuePendingSteer: jest.fn(),
    send: jest.fn((): SendResult => ({ mode: 'started', executionIds: ['exec-1'] })),
  }) as unknown as MockStreamManager;

// info 创建 mock subscriber
const createMockSubscriber = (): StreamListener => ({
  id: 'test-subscriber',
  kind: 'ipc',
  onChunk: jest.fn(),
  onDone: jest.fn(),
  onPaused: jest.fn(),
  onError: jest.fn(),
  isAlive: jest.fn(() => true),
});

// info 基础请求体
const baseReq: UnifiedStreamRequest = {
  topicId: 'agent-session:test-session',
  trigger: 'submit-message',
  userMessage: 'hello',
};

describe('dispatchStreamRequest', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 重置 canHandle 的实现（mockReturnValue 不会被 clearAllMocks 清除）
    getAgentProvider().canHandle.mockImplementation((topicId: string) =>
      topicId.startsWith('agent-session:'),
    );
    getEdgeProvider().canHandle.mockImplementation((topicId: string) =>
      !topicId.startsWith('agent-session:'),
    );
  });

  it('agent-session 主题选择 AgentChatContextProvider', async () => {
    const manager = createMockManager();
    const subscriber = createMockSubscriber();
    const agentProvider = getAgentProvider();

    agentProvider.prepareDispatch.mockResolvedValue({
      topicId: baseReq.topicId,
      models: [{ modelId: 'agent', executionId: 'exec-1', start: jest.fn() }],
      listeners: [subscriber],
      isMultiModel: false,
    });

    await dispatchStreamRequest(manager, subscriber, baseReq);

    expect(agentProvider.canHandle).toHaveBeenCalledWith(baseReq.topicId);
    expect(agentProvider.prepareDispatch).toHaveBeenCalled();
  });

  it('非 agent-session 主题选择 EdgeChatContextProvider', async () => {
    const manager = createMockManager();
    const subscriber = createMockSubscriber();
    const edgeProvider = getEdgeProvider();

    const edgeReq: UnifiedStreamRequest = {
      ...baseReq,
      topicId: 'edge-test-123',
    };

    edgeProvider.prepareDispatch.mockResolvedValue({
      topicId: edgeReq.topicId,
      models: [{ modelId: 'edge', executionId: 'default', start: jest.fn() }],
      listeners: [subscriber],
      isMultiModel: false,
    });

    await dispatchStreamRequest(manager, subscriber, edgeReq);

    expect(edgeProvider.canHandle).toHaveBeenCalledWith(edgeReq.topicId);
    expect(edgeProvider.prepareDispatch).toHaveBeenCalled();
  });

  it('调用 manager.hasLiveStream 检测活跃流', async () => {
    const manager = createMockManager();
    const subscriber = createMockSubscriber();
    const agentProvider = getAgentProvider();

    manager.hasLiveStream.mockReturnValue(true);

    agentProvider.prepareDispatch.mockResolvedValue({
      topicId: baseReq.topicId,
      models: [],
      listeners: [subscriber],
      pendingSteerUserMessageId: 'steer-1',
      isMultiModel: false,
    });

    await dispatchStreamRequest(manager, subscriber, baseReq);

    expect(manager.hasLiveStream).toHaveBeenCalledWith(baseReq.topicId);
  });

  it('调用 manager.send 并返回正确结果', async () => {
    const manager = createMockManager();
    const subscriber = createMockSubscriber();
    const agentProvider = getAgentProvider();

    const mockModels = [
      { modelId: 'agent', executionId: 'exec-1', start: jest.fn() },
    ];

    agentProvider.prepareDispatch.mockResolvedValue({
      topicId: baseReq.topicId,
      models: mockModels,
      listeners: [subscriber],
      userMessageId: 'user-1',
      isMultiModel: false,
    });

    const result = await dispatchStreamRequest(manager, subscriber, baseReq);

    expect(manager.send).toHaveBeenCalledWith({
      topicId: baseReq.topicId,
      models: mockModels,
      listeners: [subscriber],
      lifecycle: undefined,
    });

    expect(result).toEqual({
      topicId: baseReq.topicId,
      mode: 'started',
      executionIds: ['exec-1'],
      userMessageId: 'user-1',
    });
  });

  it('返回包含 userMessageId（当 Provider 设置时）', async () => {
    const manager = createMockManager();
    const subscriber = createMockSubscriber();
    const agentProvider = getAgentProvider();

    agentProvider.prepareDispatch.mockResolvedValue({
      topicId: baseReq.topicId,
      models: [],
      listeners: [subscriber],
      userMessageId: 'user-msg-123',
      pendingSteerUserMessageId: 'user-msg-123',
      isMultiModel: false,
    });

    manager.send.mockReturnValue({
      mode: 'enqueued' as const,
      executionIds: [],
    });

    const result = await dispatchStreamRequest(manager, subscriber, baseReq);

    // info 成功分支返回 UnifiedStreamResponse（含 userMessageId）
    expect(result).toEqual(
      expect.objectContaining({
        userMessageId: 'user-msg-123',
        mode: 'enqueued',
      }),
    );
  });

  it('无匹配 Provider 时返回结构化错误', async () => {
    const manager = createMockManager();
    const agentProvider = getAgentProvider();
    const edgeProvider = getEdgeProvider();

    // info 两个 Provider 都不处理该 topic
    agentProvider.canHandle.mockReturnValue(false);
    edgeProvider.canHandle.mockReturnValue(false);

    const result = await dispatchStreamRequest(
      manager,
      createMockSubscriber(),
      baseReq,
    );

    // info 返回 UnifiedStreamError，不抛出异常
    expect(result).toEqual({
      success: false,
      error: expect.stringContaining('No ChatContextProvider'),
    });
    // info 不应调用 send
    expect(manager.send).not.toHaveBeenCalled();
  });

  it('Provider.prepareDispatch 异常时返回结构化错误', async () => {
    const manager = createMockManager();
    const agentProvider = getAgentProvider();

    agentProvider.prepareDispatch.mockRejectedValue(
      new Error('provider boom'),
    );

    const result = await dispatchStreamRequest(
      manager,
      createMockSubscriber(),
      baseReq,
    );

    // info 异常被捕获并转为结构化错误
    expect(result).toEqual({
      success: false,
      error: 'provider boom',
    });
    // info 不应调用 send
    expect(manager.send).not.toHaveBeenCalled();
  });

  // info P1-D: 验证 dispatcher 透传 reservedMessages 和 siblingsGroupId 到 UnifiedStreamResponse
  it('透传 reservedMessages 和 siblingsGroupId 到 UnifiedStreamResponse', async () => {
    const manager = createMockManager();
    const subscriber = createMockSubscriber();
    const agentProvider = getAgentProvider();

    const reservedMessages = [
      { id: 'user-1', role: 'user' },
      { id: 'assistant-1', role: 'assistant' },
    ];
    const siblingsGroupId = 777;

    agentProvider.prepareDispatch.mockResolvedValue({
      topicId: baseReq.topicId,
      models: [{ modelId: 'agent', executionId: 'exec-1', start: jest.fn() }],
      listeners: [subscriber],
      isMultiModel: false,
      reservedMessages,
      siblingsGroupId,
    });

    const result = await dispatchStreamRequest(manager, subscriber, baseReq);

    // info 成功分支：返回 UnifiedStreamResponse 并透传两个 P1-D 字段
    expect(result).toEqual(
      expect.objectContaining({
        topicId: baseReq.topicId,
        mode: 'started',
        executionIds: ['exec-1'],
        reservedMessages,
        siblingsGroupId,
      }),
    );
  });

  // info P1-D: 字段缺失时 UnifiedStreamResponse 中对应字段为 undefined
  it('Provider 未设置高级字段时 response 字段为 undefined', async () => {
    const manager = createMockManager();
    const subscriber = createMockSubscriber();
    const agentProvider = getAgentProvider();

    agentProvider.prepareDispatch.mockResolvedValue({
      topicId: baseReq.topicId,
      models: [{ modelId: 'agent', executionId: 'exec-1', start: jest.fn() }],
      listeners: [subscriber],
      isMultiModel: false,
    });

    const result = (await dispatchStreamRequest(
      manager,
      subscriber,
      baseReq,
    )) as { reservedMessages?: unknown; siblingsGroupId?: number };

    expect(result.reservedMessages).toBeUndefined();
    expect(result.siblingsGroupId).toBeUndefined();
  });

  // info P1-D: 验证 dispatcher 透传 lifecycle 到 manager.send
  it('透传 lifecycle 到 manager.send', async () => {
    const manager = createMockManager();
    const subscriber = createMockSubscriber();
    const agentProvider = getAgentProvider();

    // info 使用 promptStreamLifecycle 验证非默认生命周期透传
    const { promptStreamLifecycle } = await import(
      '../../lifecycle/StreamLifecycle'
    );

    agentProvider.prepareDispatch.mockResolvedValue({
      topicId: baseReq.topicId,
      models: [{ modelId: 'agent', executionId: 'exec-1', start: jest.fn() }],
      listeners: [subscriber],
      isMultiModel: false,
      lifecycle: promptStreamLifecycle,
    });

    await dispatchStreamRequest(manager, subscriber, baseReq);

    // info manager.send 应收到 lifecycle 字段
    expect(manager.send).toHaveBeenCalledWith(
      expect.objectContaining({
        lifecycle: promptStreamLifecycle,
      }),
    );
  });

  // info P1-D: 验证 headless 标志和 continue-conversation trigger 传递
  it('continue-conversation trigger 携带 parentAnchorId 和 approvalDecisions', async () => {
    const manager = createMockManager();
    const subscriber = createMockSubscriber();
    const agentProvider = getAgentProvider();

    const continueReq: UnifiedStreamRequest = {
      topicId: baseReq.topicId,
      trigger: 'continue-conversation',
      parentAnchorId: 'anchor-1',
      approvalDecisions: [{ toolCallId: 'call-1', decision: 'approve' }],
      headless: true,
    };

    agentProvider.prepareDispatch.mockResolvedValue({
      topicId: continueReq.topicId,
      models: [{ modelId: 'agent', executionId: 'exec-1', start: jest.fn() }],
      listeners: [subscriber],
      isMultiModel: false,
    });

    const result = await dispatchStreamRequest(manager, subscriber, continueReq);

    // info Provider.prepareDispatch 应收到完整请求体（含 headless / parentAnchorId）
    expect(agentProvider.prepareDispatch).toHaveBeenCalledWith(
      subscriber,
      continueReq,
      { hasLiveStream: false },
    );
    expect(result).toEqual(
      expect.objectContaining({
        topicId: continueReq.topicId,
        mode: 'started',
      }),
    );
  });

  // info P1-D: 验证 steer-continuation trigger 传递
  it('steer-continuation trigger 携带 steerUserMessageId', async () => {
    const manager = createMockManager();
    const subscriber = createMockSubscriber();
    const agentProvider = getAgentProvider();

    const steerReq: UnifiedStreamRequest = {
      topicId: baseReq.topicId,
      trigger: 'steer-continuation',
      steerUserMessageId: 'steer-msg-1',
      reasoningEffort: 'high',
    };

    agentProvider.prepareDispatch.mockResolvedValue({
      topicId: steerReq.topicId,
      models: [{ modelId: 'agent', executionId: 'exec-1', start: jest.fn() }],
      listeners: [subscriber],
      isMultiModel: false,
    });

    await dispatchStreamRequest(manager, subscriber, steerReq);

    // info Provider.prepareDispatch 应收到完整请求体
    expect(agentProvider.prepareDispatch).toHaveBeenCalledWith(
      subscriber,
      steerReq,
      { hasLiveStream: false },
    );
  });
});
