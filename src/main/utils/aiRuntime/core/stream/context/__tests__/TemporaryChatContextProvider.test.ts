/**
 * @jest-environment node
 */
// info TemporaryChatContextProvider 测试
// info 验证临时聊天的创建、消息管理、trigger 限制和活跃流限制

// info mock logger
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock topic 工具函数
jest.mock('../../../../agentSession/topic', () => ({
  isAgentSessionTopic: jest.fn(
    (topicId: string) => topicId.startsWith('agent-session:'),
  ),
}));

// info mock Edge AI agent 依赖
jest.mock('../../../../agents/EdgeAiAgent', () => ({
  getEdgeAiAgent: jest.fn(),
}));

jest.mock('../../../../agents/edge/edgeIpcBridge', () => ({
  getEdgeIpcBridge: jest.fn(() => ({
    setMask: jest.fn().mockResolvedValue(undefined),
    clearHighlight: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock('../../../tools/approvalWaiter', () => ({
  registerApprovalWaiter: jest.fn(),
}));

jest.mock('../../../tools/toolExecutor', () => ({
  executeToolAndBuildResumeMessage: jest.fn(),
}));

jest.mock('../../../toolAdapter', () => ({
  markToolApproved: jest.fn(),
}));

import { TemporaryChatContextProvider } from '../TemporaryChatContextProvider';
import type { StreamListener } from '../../types';
import type { UnifiedStreamRequest } from '../ChatContextProvider';

// info 创建 mock subscriber
const createSubscriber = (): StreamListener => ({
  id: 'sub-1',
  kind: 'ipc',
  onChunk: jest.fn(),
  onDone: jest.fn(),
  onPaused: jest.fn(),
  onError: jest.fn(),
  isAlive: jest.fn(() => true),
});

describe('TemporaryChatContextProvider', () => {
  let provider: TemporaryChatContextProvider;

  beforeEach(() => {
    jest.clearAllMocks();
    provider = new TemporaryChatContextProvider();
  });

  describe('canHandle', () => {
    it('已注册的临时 topic 返回 true', () => {
      provider.createTopic('temp-1');
      expect(provider.canHandle('temp-1')).toBe(true);
    });

    it('未注册的 topic 返回 false', () => {
      expect(provider.canHandle('temp-unknown')).toBe(false);
    });

    it('agent-session topic 永远返回 false', () => {
      provider.createTopic('agent-session:1');
      expect(provider.canHandle('agent-session:1')).toBe(false);
    });
  });

  describe('createTopic / hasTopic / clearTopic', () => {
    it('createTopic 注册新 topic', () => {
      expect(provider.hasTopic('temp-1')).toBe(false);
      provider.createTopic('temp-1');
      expect(provider.hasTopic('temp-1')).toBe(true);
    });

    it('createTopic 幂等 - 重复调用不覆盖', () => {
      provider.createTopic('temp-1');
      provider.getMessages('temp-1'); // 初始化
      provider.createTopic('temp-1'); // 不应覆盖
      expect(provider.hasTopic('temp-1')).toBe(true);
    });

    it('clearTopic 清除 topic', () => {
      provider.createTopic('temp-1');
      provider.clearTopic('temp-1');
      expect(provider.hasTopic('temp-1')).toBe(false);
    });

    it('getMessages 返回空数组（未注册时）', () => {
      expect(provider.getMessages('temp-unknown')).toEqual([]);
    });
  });

  describe('prepareDispatch - trigger 限制', () => {
    it('submit-message trigger 被接受', async () => {
      provider.createTopic('temp-1');
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'temp-1',
        trigger: 'submit-message',
        userMessage: 'hello',
      };

      const result = await provider.prepareDispatch(subscriber, req, {
        hasLiveStream: false,
      });

      expect(result.topicId).toBe('temp-1');
      expect(result.models).toHaveLength(1);
      expect(result.isMultiModel).toBe(false);
    });

    it('continue-conversation trigger 被拒绝', async () => {
      provider.createTopic('temp-1');
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'temp-1',
        trigger: 'continue-conversation',
        parentAnchorId: 'anchor-1',
        approvalDecisions: [],
      };

      await expect(
        provider.prepareDispatch(subscriber, req, { hasLiveStream: false }),
      ).rejects.toThrow(/不支持.*continue-conversation/);
    });

    it('steer-continuation trigger 被拒绝', async () => {
      provider.createTopic('temp-1');
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'temp-1',
        trigger: 'steer-continuation',
        steerUserMessageId: 'msg-1',
      };

      await expect(
        provider.prepareDispatch(subscriber, req, { hasLiveStream: false }),
      ).rejects.toThrow(/不支持.*steer-continuation/);
    });
  });

  describe('prepareDispatch - 活跃流限制', () => {
    it('hasLiveStream=true 时拒绝提交', async () => {
      provider.createTopic('temp-1');
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'temp-1',
        trigger: 'submit-message',
        userMessage: 'hello',
      };

      await expect(
        provider.prepareDispatch(subscriber, req, { hasLiveStream: true }),
      ).rejects.toThrow(/不支持在流运行中提交/);
    });
  });

  describe('prepareDispatch - 参数校验', () => {
    it('缺少 userMessage 时抛出错误', async () => {
      provider.createTopic('temp-1');
      const subscriber = createSubscriber();
      const req = {
        topicId: 'temp-1',
        trigger: 'submit-message',
      } as UnifiedStreamRequest;

      await expect(
        provider.prepareDispatch(subscriber, req, { hasLiveStream: false }),
      ).rejects.toThrow(/userMessage/);
    });

    it('topic 不存在时抛出错误', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'temp-unknown',
        trigger: 'submit-message',
        userMessage: 'hello',
      };

      await expect(
        provider.prepareDispatch(subscriber, req, { hasLiveStream: false }),
      ).rejects.toThrow(/topic 不存在/);
    });
  });

  describe('prepareDispatch - 消息历史管理', () => {
    it('提交消息时追加到内存历史', async () => {
      provider.createTopic('temp-1');
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'temp-1',
        trigger: 'submit-message',
        userMessage: 'first message',
      };

      await provider.prepareDispatch(subscriber, req, {
        hasLiveStream: false,
      });

      const messages = provider.getMessages('temp-1');
      expect(messages).toHaveLength(1);
      expect(messages[0].role).toBe('user');
      expect(messages[0].content).toBe('first message');
    });

    it('多次提交追加多条消息', async () => {
      provider.createTopic('temp-1');
      const subscriber1 = createSubscriber();
      const subscriber2 = createSubscriber();

      await provider.prepareDispatch(subscriber1, {
        topicId: 'temp-1',
        trigger: 'submit-message',
        userMessage: 'first',
      }, { hasLiveStream: false });

      await provider.prepareDispatch(subscriber2, {
        topicId: 'temp-1',
        trigger: 'submit-message',
        userMessage: 'second',
      }, { hasLiveStream: false });

      const messages = provider.getMessages('temp-1');
      expect(messages).toHaveLength(2);
      expect(messages[0].content).toBe('first');
      expect(messages[1].content).toBe('second');
    });
  });

  describe('prepareDispatch - 返回值', () => {
    it('返回正确的 PreparedDispatch 结构', async () => {
      provider.createTopic('temp-1');
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'temp-1',
        trigger: 'submit-message',
        userMessage: 'hello',
        edgeParams: { modelId: 'custom-model' },
      };

      const result = await provider.prepareDispatch(subscriber, req, {
        hasLiveStream: false,
      });

      expect(result.topicId).toBe('temp-1');
      expect(result.models).toHaveLength(1);
      expect(result.models[0].modelId).toBe('custom-model');
      expect(result.models[0].executionId).toBe('default');
      expect(typeof result.models[0].start).toBe('function');
      expect(result.listeners).toContain(subscriber);
      expect(result.isMultiModel).toBe(false);
      expect(result.siblingsGroupId).toBeDefined();
    });

    it('无 modelId 时使用默认值', async () => {
      provider.createTopic('temp-1');
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        topicId: 'temp-1',
        trigger: 'submit-message',
        userMessage: 'hello',
      };

      const result = await provider.prepareDispatch(subscriber, req, {
        hasLiveStream: false,
      });

      expect(result.models[0].modelId).toBe('temporary-ai');
    });
  });
});
