// info Agent Session 会话同步端点测试
// info 测试 Agent 会话的预加载、关闭预热、开始轮次、发送消息、关闭会话操作

// info 模拟 AgentSessionRuntimeService（隔离业务逻辑层）
jest.mock('../../../../aiRuntime/agentSession/AgentSessionRuntimeService', () => ({
  getAgentSessionRuntimeService: jest.fn(() => ({
    primeConnection: jest.fn().mockResolvedValue(undefined),
    releaseIdleConnection: jest.fn(),
  })),
}));

// info 模拟 logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  prewarmAgentSession,
  closeAgentSessionWarm,
} from '../agentSession';
import {
  beginAgentSessionTurn,
  enqueueAgentSessionUserMessage,
  closeAgentSession,
} from '../agentSessionTurn';

// info 辅助函数：创建请求体
function makeRequest(body: unknown) {
  return { requestBody: { body } };
}

describe('agentSessionSync', () => {
  const testAgentId = 'test-agent-sync';
  const testTopicId = 'test-topic-sync';
  let sessionId: string | null = null;

  describe('prewarmAgentSession', () => {
    // info 预加载会话
    it('应该预加载 Agent 会话', async () => {
      const result = await prewarmAgentSession(
        makeRequest({
          sessionId: `${testAgentId}:${testTopicId}`,
        }) as never,
      );

      expect(result.data).toBeDefined();
      const data = result.data as Record<string, unknown>;
      expect(data.success).toBe(true);
    });

    // info 缺少 sessionId 应该返回 success: false
    it('缺少 sessionId 应该返回 success: false', async () => {
      const result = await prewarmAgentSession(
        makeRequest({}) as never,
      );

      expect(result.data).toBeDefined();
      const data = result.data as Record<string, unknown>;
      expect(data.success).toBe(false);
    });
  });

  describe('closeAgentSessionWarm', () => {
    // info 关闭预热
    it('应该关闭会话预热', async () => {
      if (!sessionId) {
        sessionId = 'test-session-id';
      }

      const result = await closeAgentSessionWarm(
        makeRequest({ sessionId }) as never,
      );

      expect(result.data).toBeDefined();
      const data = result.data as Record<string, unknown>;
      expect(data.success).toBe(true);
    });
  });

  describe('beginAgentSessionTurn', () => {
    // info 开始对话轮次
    it('缺少 sessionId 应该返回 success: false', async () => {
      const result = await beginAgentSessionTurn(
        makeRequest({}) as never,
      );

      expect(result.data).toBeDefined();
      const data = result.data as Record<string, unknown>;
      expect(data.success).toBe(false);
    });
  });

  describe('enqueueAgentSessionUserMessage', () => {
    // info 发送消息缺少参数应该返回 success: false
    it('缺少 sessionId 应该返回 success: false', async () => {
      const result = await enqueueAgentSessionUserMessage(
        makeRequest({
          message: '测试消息',
        }) as never,
      );

      expect(result.data).toBeDefined();
      const data = result.data as Record<string, unknown>;
      expect(data.success).toBe(false);
    });
  });

  describe('closeAgentSession', () => {
    // info 关闭会话缺少参数应该返回 success: false
    it('缺少 sessionId 应该返回 success: false', async () => {
      const result = await closeAgentSession(
        makeRequest({}) as never,
      );

      expect(result.data).toBeDefined();
      const data = result.data as Record<string, unknown>;
      expect(data.success).toBe(false);
    });
  });
});