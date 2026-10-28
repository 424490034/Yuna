/**
 * @jest-environment node
 */
// info edge/ai/sessions getSession 回归测试
// info 覆盖：普通 edge 会话走原逻辑

// info mock logger
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock EdgeAiAgent（保留会话元数据/消息读取桩）
const mockGetSessionMeta = jest.fn();
const mockGetSessionMessages = jest.fn();
jest.mock('../../../../../aiRuntime/agents/EdgeAiAgent', () => ({
  getEdgeAiAgent: jest.fn(() => ({
    getSessionMeta: mockGetSessionMeta,
    getSessionMessages: mockGetSessionMessages,
  })),
}));

import { getSession } from '../sessions';

// info 每个用例前清理 mock 调用记录
beforeEach(() => {
  mockGetSessionMeta.mockClear();
  mockGetSessionMessages.mockClear();
});

// info 构造 LogicFuncProps 动态请求
function makeRequest(conversationId: string) {
  return {
    source: 0,
    requestBody: { body: { conversationId } },
    responseBody: { body: undefined },
  } as never;
}

describe('edge sessions/get 普通会话', () => {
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
  });
});
