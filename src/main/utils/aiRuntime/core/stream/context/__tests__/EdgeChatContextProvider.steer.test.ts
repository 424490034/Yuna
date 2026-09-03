/**
 * @jest-environment node
 */
// info EdgeChatContextProvider steer 相关单元测试
// info 覆盖：inject 分支入队即持久化（enqueue-only dispatch）

// info mock logger
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock EdgeAiAgent（含消息能力）
const mockAgent = {
  chat: jest.fn(),
  appendMessage: jest.fn(),
  getMessage: jest.fn(),
};

jest.mock('../../../../agents/EdgeAiAgent', () => ({
  getEdgeAiAgent: jest.fn(() => mockAgent),
  // info 统一流路径的 Playwright 装配/audience 授予（迁移后正常分支挂载）
  prepareEdgeChatInfra: jest.fn(),
}));

// info mock approvalWaiter
jest.mock('../../../tools/approvalWaiter', () => ({
  registerApprovalWaiter: jest.fn(),
}));

// info mock toolExecutor
jest.mock('../../../tools/toolExecutor', () => ({
  executeToolAndBuildResumeMessage: jest.fn(),
}));

// info mock toolAdapter
jest.mock('../../../toolAdapter', () => ({
  markToolApproved: jest.fn(),
}));

// info mock topic
jest.mock('../../../../agentSession/topic', () => ({
  isAgentSessionTopic: jest.fn(
    (topicId: string) => topicId.startsWith('agent-session:'),
  ),
}));

// info mock stream（getStreamManager）
jest.mock('../../index', () => ({
  getStreamManager: jest.fn(() => ({
    broadcastDone: jest.fn(),
    broadcastError: jest.fn(),
    broadcastPaused: jest.fn(),
  })),
}));

// info mock chatStreamAdapter（withIdleTimeout 直接透传）
jest.mock('../../../chatStreamAdapter', () => ({
  withIdleTimeout: jest.fn((gen: unknown) => gen),
}));

import { edgeChatContextProvider } from '../EdgeChatContextProvider';
import type { StreamListener } from '../../types';
import type { UnifiedStreamRequest } from '../ChatContextProvider';

// info 创建 mock subscriber
const createSubscriber = (): StreamListener => ({
  id: 'test-subscriber',
  kind: 'ipc',
  onChunk: jest.fn(),
  onDone: jest.fn(),
  onPaused: jest.fn(),
  onError: jest.fn(),
  isAlive: jest.fn(() => true),
});

// info inject 分支基础请求（hasLiveStream=true）
function makeInjectReq(
  overrides: Partial<UnifiedStreamRequest> = {},
): UnifiedStreamRequest {
  return {
    topicId: 'edge-steer-1',
    trigger: 'submit-message',
    userMessage: '排队消息',
    edgeParams: {},
    ...overrides,
  };
}

describe('EdgeChatContextProvider inject 分支（steer 入队即持久化）', () => {
  // 测试用例: 入队即持久化 + enqueue-only dispatch（D1）
  it('inject 分支持久化 user 行并返回 enqueue-only', async () => {
    mockAgent.appendMessage.mockResolvedValue('row-id-1');
    const subscriber = createSubscriber();

    const prepared = await edgeChatContextProvider.prepareDispatch(
      subscriber,
      makeInjectReq({
        edgeParams: {
          clientMessageId: 'client-1',
          modelId: 'model-x',
          conversationId: 'chat-1',
        },
      }),
      { hasLiveStream: true },
    );

    // info user 行即时持久化（会话归属与正常 chat 循环一致：edgeParams.conversationId）
    expect(mockAgent.appendMessage).toHaveBeenCalledWith(
      'chat-1',
      { role: 'user', content: '排队消息' },
      'complete',
      { clientMessageId: 'client-1', modelId: 'model-x' },
    );
    // info enqueue-only：不启动新 model
    expect(prepared.models).toHaveLength(0);
    expect(prepared.pendingSteerUserMessageId).toBe('row-id-1');
    // info 渲染端乐观回显骨架
    expect(prepared.reservedMessages).toEqual([
      expect.objectContaining({
        id: 'row-id-1',
        role: 'user',
        content: '排队消息',
      }),
    ]);
  });

  // 测试用例: reasoningEffort 透传 pendingSteerReasoningEffort
  it('reasoningEffort 透传', async () => {
    mockAgent.appendMessage.mockResolvedValue('row-id-2');

    const prepared = await edgeChatContextProvider.prepareDispatch(
      createSubscriber(),
      makeInjectReq({ reasoningEffort: 'high' }),
      { hasLiveStream: true },
    );

    expect(prepared.pendingSteerReasoningEffort).toBe('high');
    expect(prepared.pendingSteerUserMessageId).toBe('row-id-2');
  });

  // 测试用例: 无 conversationId 时回退 'default'（与 createFeatureAgent.chat 推导规则一致）
  it('无 conversationId 回退 default 会话', async () => {
    mockAgent.appendMessage.mockResolvedValue('row-id-3');

    await edgeChatContextProvider.prepareDispatch(
      createSubscriber(),
      makeInjectReq({ edgeParams: {} }),
      { hasLiveStream: true },
    );

    expect(mockAgent.appendMessage).toHaveBeenCalledWith(
      'default',
      { role: 'user', content: '排队消息' },
      'complete',
      { clientMessageId: undefined, modelId: undefined },
    );
  });

  // 测试用例: 持久化失败抛错（由 dispatcher 捕获返回错误分支）
  it('持久化失败抛错', async () => {
    mockAgent.appendMessage.mockRejectedValue(new Error('db down'));

    await expect(
      edgeChatContextProvider.prepareDispatch(
        createSubscriber(),
        makeInjectReq(),
        { hasLiveStream: true },
      ),
    ).rejects.toThrow('db down');
  });
});

describe('EdgeChatContextProvider steer-continuation 分支（链式续跑消费）', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info chat 循环：首事件即 done，start() 干净退出
    mockAgent.chat.mockImplementation(async function* () {
      yield { type: 'done', finishReason: 'stop' };
    });
  });

  // info steer-continuation 基础请求
  function makeContinuationReq(
    overrides: Partial<UnifiedStreamRequest> = {},
  ): UnifiedStreamRequest {
    return {
      topicId: 'edge:chat-9',
      trigger: 'steer-continuation',
      userMessage: 'steer 文本',
      steerUserMessageId: 'msg-9',
      edgeParams: { conversationId: 'chat-9', modelId: 'model-x' },
      ...overrides,
    };
  }

  // 测试用例: steer-continuation 走正常 model 启动（不触发 inject 分支，即使 hasLiveStream=true 防御）
  it('启动正常 model 且不触发 inject 分支', async () => {
    const prepared = await edgeChatContextProvider.prepareDispatch(
      createSubscriber(),
      makeContinuationReq(),
      { hasLiveStream: true },
    );

    // info 正常 model 启动（enqueue-only 只发生在 submit-message + 活跃流）
    expect(prepared.models).toHaveLength(1);
    expect(prepared.models[0].executionId).toBe('default');
    // info 不产生 steer 入队标记（队列消费方是本轮 dispatch 自身）
    expect(prepared.pendingSteerUserMessageId).toBeUndefined();

    // info 启动执行后 chat 参数携带 D7/D8 标记
    await prepared.models[0].start();
    expect(mockAgent.chat).toHaveBeenCalledTimes(1);
    const chatParams = mockAgent.chat.mock.calls[0][0];
    expect(chatParams).toMatchObject({
      message: 'steer 文本',
      skipUserPersist: true,
      steerExcludeMessageId: 'msg-9',
      modelId: 'model-x',
      conversationId: 'chat-9',
    });
    // info D7：无 parentAnchorId（非分支场景，user 行已存在）
    expect(chatParams.parentAnchorId).toBeUndefined();
  });

  // 测试用例: 缺 steerUserMessageId → throw
  it('缺 steerUserMessageId 抛错', async () => {
    await expect(
      edgeChatContextProvider.prepareDispatch(
        createSubscriber(),
        makeContinuationReq({ steerUserMessageId: undefined }),
        { hasLiveStream: false },
      ),
    ).rejects.toThrow('steerUserMessageId');
  });

  // 测试用例: 非 steer-continuation 触发不携带过滤标记（普通轮行为不变）
  it('普通轮不带 skipUserPersist 与过滤标记', async () => {
    mockAgent.chat.mockImplementation(async function* () {
      yield { type: 'done', finishReason: 'stop' };
    });

    const prepared = await edgeChatContextProvider.prepareDispatch(
      createSubscriber(),
      {
        topicId: 'edge:chat-10',
        trigger: 'submit-message',
        userMessage: '普通消息',
        edgeParams: { conversationId: 'chat-10' },
      },
      { hasLiveStream: false },
    );

    await prepared.models[0].start();
    const chatParams = mockAgent.chat.mock.calls[0][0];
    expect(chatParams.skipUserPersist).toBeUndefined();
    expect(chatParams.steerExcludeMessageId).toBeUndefined();
  });
});
