/**
 * @jest-environment node
 */
// info edge/ai/sessions getSession agent-session 前缀分流测试
// info 覆盖：agent-session 主题分流到 AgentSessionMessageService 线性链映射；普通会话走原逻辑不变

// info mock logger
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock EdgeAiAgent（阻断其依赖链）
const mockGetSessionMeta = jest.fn();
const mockGetSessionMessages = jest.fn();
jest.mock('../../../../../aiRuntime/agents/EdgeAiAgent', () => ({
  getEdgeAiAgent: jest.fn(() => ({
    getSessionMeta: mockGetSessionMeta,
    getSessionMessages: mockGetSessionMessages,
  })),
}));

// info mock agent-session 持久化 service
const mockListSessionMessages = jest.fn();
const mockHasSessionMessages = jest.fn();
jest.mock(
  '../../../../../aiRuntime/agentSession/persistence/AgentSessionSqliteBackend',
  () => ({
    getAgentSessionMessageService: jest.fn(() => ({
      listSessionMessages: mockListSessionMessages,
      hasSessionMessages: mockHasSessionMessages,
    })),
  }),
);

import { getSession } from '../sessions';

// info 每个用例前清理 mock 调用记录
beforeEach(() => {
  mockListSessionMessages.mockClear();
  mockHasSessionMessages.mockClear();
  mockGetSessionMeta.mockClear();
  mockGetSessionMessages.mockClear();
});

// info 构造 LogicFuncProps 形态请求
function makeRequest(conversationId: string) {
  return {
    source: 0,
    requestBody: { body: { conversationId } },
    responseBody: { body: undefined },
  } as never;
}

describe('edge sessions/get agent-session 分流', () => {
  // 测试用例: agent-session 主题返回线性链映射（不走 EdgeAiAgent）
  it('agent-session 主题分流', async () => {
    mockListSessionMessages.mockResolvedValue([
      {
        id: 'u1',
        sessionId: 's1',
        role: 'user',
        data: { parts: [{ type: 'text', text: '你好' }] },
        status: 'success',
        createdAt: 1000,
        updatedAt: 1000,
      },
      {
        id: 'a1',
        sessionId: 's1',
        role: 'assistant',
        data: {
          parts: [
            { type: 'text', text: '回答' },
            {
              type: 'tool',
              toolName: 'read_file',
              state: 'output-available',
              input: '{}',
              output: 'ok',
            },
          ],
        },
        status: 'success',
        modelId: 'model-x',
        stats: { usage: { totalTokens: 42 }, turnId: 't1' },
        createdAt: 2000,
        updatedAt: 2000,
      },
    ]);

    const res = await getSession(makeRequest('agent-session:s1'));

    expect(res.data.meta).toBeNull();
    expect(res.data.messages).not.toBeNull();
    expect(res.data.messages?.total).toBe(2);
    expect(res.data.messages?.activeNodeId).toBe('a1');
    const messages = res.data.messages?.messages ?? [];
    // info 线性消息顺序保持
    expect(messages.map((m) => m.message.id)).toEqual(['u1', 'a1']);
    // info user 消息映射：parts 首个 text part → content
    expect(messages[0].message.role).toBe('user');
    expect(messages[0].message.content).toBe('你好');
    // info assistant 消息映射：parts + modelId + tokenUsage 从 stats.usage 提取
    expect(messages[1].message.modelId).toBe('model-x');
    expect(messages[1].message.tokenUsage?.totalTokens).toBe(42);
    // info 不调用 EdgeAiAgent
    expect(mockGetSessionMeta).not.toHaveBeenCalled();
  });

  // 测试用例: 空会话返回 messages: null
  it('空会话返回 null', async () => {
    mockListSessionMessages.mockResolvedValue([]);

    const res = await getSession(makeRequest('agent-session:empty'));

    expect(res.data.messages).toBeNull();
  });

  // 测试用例: 普通会话走原逻辑不变
  it('普通会话走原逻辑', async () => {
    mockGetSessionMeta.mockResolvedValue({ id: 'edge-1', title: 'Edge' });
    mockGetSessionMessages.mockResolvedValue([
      {
        id: 'm1',
        topicId: 'edge-1',
        role: 'user',
        content: 'hi',
        status: 'success',
        isActiveBranch: 1,
        createdAt: 1000,
      },
    ]);

    const res = await getSession(makeRequest('edge-1'));

    expect(res.data.meta).toEqual({ id: 'edge-1', title: 'Edge' });
    expect(res.data.messages?.total).toBe(1);
    expect(mockListSessionMessages).not.toHaveBeenCalled();
  });
});
