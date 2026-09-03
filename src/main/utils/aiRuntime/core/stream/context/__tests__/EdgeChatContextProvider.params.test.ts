/**
 * @jest-environment node
 */
// info EdgeChatContextProvider 全参数透传测试（edge → 统一流迁移）
// info 覆盖：edgeParams 全字段提取透传 / prepareEdgeChatInfra 挂载 / 缺省行为不变

// info mock logger
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock EdgeAiAgent（chat 受控事件流 + prepareEdgeChatInfra spy + 消息能力真实签名）
const mockAgent = {
  chat: jest.fn(),
  appendMessage: jest.fn(),
  getMessage: jest.fn(),
  getSessionMessages: jest.fn(),
};

const mockPrepareEdgeChatInfra = jest.fn();

jest.mock('../../../../agents/EdgeAiAgent', () => ({
  getEdgeAiAgent: jest.fn(() => mockAgent),
  prepareEdgeChatInfra: mockPrepareEdgeChatInfra,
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

// info mock stream（getStreamManager 可引用对象 — 输出桥接断言用）
const mockStreamManager = {
  broadcastChunk: jest.fn(),
  broadcastDone: jest.fn(),
  broadcastError: jest.fn(),
  broadcastPaused: jest.fn(),
};

jest.mock('../../index', () => ({
  getStreamManager: jest.fn(() => mockStreamManager),
}));

// info mock chatStreamAdapter（withIdleTimeout 直接透传）
jest.mock('../../../chatStreamAdapter', () => ({
  withIdleTimeout: jest.fn((gen: unknown) => gen),
}));

import { edgeChatContextProvider } from '../EdgeChatContextProvider';
import { prepareEdgeChatInfra } from '../../../../agents/EdgeAiAgent';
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

// info chat 循环：首事件即 done，start() 干净退出
function mockChatDone(): void {
  mockAgent.chat.mockImplementation(async function* () {
    yield { type: 'done', finishReason: 'stop' };
  });
}

// info chat 循环：产出受控事件序列（输出桥接用例）
function mockChatEvents(
  events: Array<Record<string, unknown>>,
  final: 'done' | 'error' = 'done',
): void {
  mockAgent.chat.mockImplementation(async function* () {
    for (const event of events) {
      yield event;
    }
    yield { type: final, finishReason: 'stop' };
  });
}

describe('EdgeChatContextProvider 正常分支全参数透传（迁移）', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockChatDone();
  });

  // info 构造正常分支请求（hasLiveStream=false）
  function makeReq(edgeParams: Record<string, unknown>): UnifiedStreamRequest {
    return {
      topicId: 'edge:chat-params',
      trigger: 'submit-message',
      userMessage: '迁移消息',
      edgeParams,
    };
  }

  // 测试用例: 全参数透传（files/knowledgeBaseIds/references/webSearch/planModelId/smallModelId/fastMode/cwd/tabId）
  it('edgeParams 全字段透传到 chatParams', async () => {
    const files = [{ name: 'a.png', path: '/tmp/a.png' }];
    const references = [{ id: 'ref-1', promptText: '@引用' }];

    const prepared = await edgeChatContextProvider.prepareDispatch(
      createSubscriber(),
      makeReq({
        conversationId: 'chat-params',
        elementContext: { selector: '#btn' },
        skillFilter: ['skill-a'],
        tabUrl: 'https://example.com',
        tabId: 'tab-9',
        sessionStatus: 'active',
        modelId: 'model-x',
        temperature: 0.5,
        maxTokens: 2048,
        reasoningEffort: 'high',
        clientMessageId: 'client-1',
        files,
        knowledgeBaseIds: [1, 2],
        references,
        webSearch: true,
        planModelId: 'plan-model',
        smallModelId: 'small-model',
        fastMode: true,
        cwd: 'd:/workspace',
      }),
      { hasLiveStream: false },
    );

    // info 正常 model 启动
    expect(prepared.models).toHaveLength(1);
    await prepared.models[0].start();

    expect(mockAgent.chat).toHaveBeenCalledTimes(1);
    const chatParams = mockAgent.chat.mock.calls[0][0];
    expect(chatParams).toMatchObject({
      message: '迁移消息',
      conversationId: 'chat-params',
      elementContext: { selector: '#btn' },
      skillFilter: ['skill-a'],
      tabUrl: 'https://example.com',
      tabId: 'tab-9',
      sessionStatus: 'active',
      modelId: 'model-x',
      temperature: 0.5,
      maxTokens: 2048,
      reasoningEffort: 'high',
      clientMessageId: 'client-1',
      files,
      knowledgeBaseIds: [1, 2],
      references,
      webSearch: true,
      planModelId: 'plan-model',
      smallModelId: 'small-model',
      fastMode: true,
      cwd: 'd:/workspace',
    });
  });

  // 测试用例: prepareEdgeChatInfra 在 start 执行时挂载（conversationId + tabId）
  it('start 执行时挂载 prepareEdgeChatInfra', async () => {
    const prepared = await edgeChatContextProvider.prepareDispatch(
      createSubscriber(),
      makeReq({ conversationId: 'chat-infra', tabId: 'tab-7' }),
      { hasLiveStream: false },
    );

    expect(prepared.models).toHaveLength(1);
    await prepared.models[0].start();

    expect(prepareEdgeChatInfra).toHaveBeenCalledWith('chat-infra', 'tab-7');
  });

  // 测试用例: 缺省行为不变（最小 edgeParams，新字段 undefined）
  it('最小 edgeParams 时新字段 undefined（回归）', async () => {
    const prepared = await edgeChatContextProvider.prepareDispatch(
      createSubscriber(),
      makeReq({ conversationId: 'chat-min' }),
      { hasLiveStream: false },
    );

    await prepared.models[0].start();

    const chatParams = mockAgent.chat.mock.calls[0][0];
    expect(chatParams).toMatchObject({
      message: '迁移消息',
      conversationId: 'chat-min',
    });
    expect(chatParams.fastMode).toBeUndefined();
    expect(chatParams.planModelId).toBeUndefined();
    expect(chatParams.smallModelId).toBeUndefined();
    expect(chatParams.cwd).toBeUndefined();
    expect(chatParams.files).toBeUndefined();
    expect(chatParams.knowledgeBaseIds).toBeUndefined();
    expect(chatParams.webSearch).toBeUndefined();
    expect(chatParams.tabId).toBeUndefined();
  });
});

describe('EdgeChatContextProvider 输出桥接（统一流 topicId）', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 构造正常分支请求
  function makeReq(): UnifiedStreamRequest {
    return {
      topicId: 'edge:chat-bridge',
      trigger: 'submit-message',
      userMessage: '桥接消息',
      edgeParams: { conversationId: 'chat-bridge' },
    };
  }

  // 测试用例: chunk 桥接 — 非终态事件以 req.topicId 转发 broadcastChunk
  it('text-delta/token-usage 转发到统一流 topicId', async () => {
    mockChatEvents([
      { type: 'text-delta', content: '你' },
      { type: 'token-usage', inputTokens: 1, outputTokens: 2 },
      { type: 'text-delta', content: '好' },
    ]);

    const prepared = await edgeChatContextProvider.prepareDispatch(
      createSubscriber(),
      makeReq(),
      { hasLiveStream: false },
    );
    await prepared.models[0].start();

    // info 三条非终态事件全部桥接（done 除外）
    expect(mockStreamManager.broadcastChunk).toHaveBeenCalledTimes(3);
    expect(mockStreamManager.broadcastChunk).toHaveBeenCalledWith(
      'edge:chat-bridge',
      'default',
      expect.objectContaining({
        topicId: 'edge:chat-bridge',
        executionId: 'default',
        chunk: { type: 'text-delta', content: '你' },
      }),
    );
  });

  // 测试用例: done 桥接 — 正常完成 broadcastDone 收口一次
  it('正常完成时 broadcastDone 收口', async () => {
    mockChatDone();

    const prepared = await edgeChatContextProvider.prepareDispatch(
      createSubscriber(),
      makeReq(),
      { hasLiveStream: false },
    );
    await prepared.models[0].start();

    expect(mockStreamManager.broadcastDone).toHaveBeenCalledTimes(1);
    expect(mockStreamManager.broadcastDone).toHaveBeenCalledWith(
      'edge:chat-bridge',
      expect.objectContaining({
        topicId: 'edge:chat-bridge',
        executionId: 'default',
      }),
    );
  });

  // 测试用例: done/error 事件不重复 broadcastChunk（终态由 Provider 广播收口）
  it('终态事件不重复转发 chunk', async () => {
    mockChatEvents([{ type: 'text-delta', content: 'hi' }]);

    const prepared = await edgeChatContextProvider.prepareDispatch(
      createSubscriber(),
      makeReq(),
      { hasLiveStream: false },
    );
    await prepared.models[0].start();

    // info 仅 text-delta 桥接 1 次；agent 末尾的 done 事件不转发
    expect(mockStreamManager.broadcastChunk).toHaveBeenCalledTimes(1);
    // info 且 broadcastDone 收口
    expect(mockStreamManager.broadcastDone).toHaveBeenCalledTimes(1);
  });
});
