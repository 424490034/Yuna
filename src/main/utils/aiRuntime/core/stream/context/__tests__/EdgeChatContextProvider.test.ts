/**
 * @jest-environment node
 */
// info EdgeChatContextProvider 单元测试
// info 测试 canHandle / prepareDispatch（参数解析 + chatParams 构造 + start 函数 + inject 分支）

// info mock logger
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock EdgeAiAgent
const mockAgent = {
  chat: jest.fn(),
};

jest.mock('../../../../agents/EdgeAiAgent', () => ({
  getEdgeAiAgent: jest.fn(() => mockAgent),
}));

// info mock edgeIpcBridge
const mockEdgeIpcBridge = {
  setMask: jest.fn().mockResolvedValue(undefined),
  clearHighlight: jest.fn().mockResolvedValue(undefined),
};

jest.mock('../../../../agents/edge/edgeIpcBridge', () => ({
  getEdgeIpcBridge: jest.fn(() => mockEdgeIpcBridge),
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

import { edgeChatContextProvider } from '../EdgeChatContextProvider';
import type { StreamListener } from '../../types';
import type { UnifiedStreamRequest } from '../ChatContextProvider';
// info jest.mock hoist 后 import 拿到的是 mock 版本
import { registerApprovalWaiter } from '../../../tools/approvalWaiter';
import { executeToolAndBuildResumeMessage } from '../../../tools/toolExecutor';
import { markToolApproved } from '../../../toolAdapter';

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

// info 基础请求体
const baseReq: UnifiedStreamRequest = {
  topicId: 'edge-test-123',
  trigger: 'submit-message',
  userMessage: 'hello',
};

// info 创建 mock async generator
function createMockAsyncGenerator(
  events: Array<{ type: string; [key: string]: unknown }>,
): AsyncIterable<{ type: string; [key: string]: unknown }> {
  return {
    [Symbol.asyncIterator]() {
      let i = 0;
      return {
        async next() {
          if (i < events.length) {
            return { value: events[i++], done: false };
          }
          return { value: undefined, done: true };
        },
      };
    },
  };
}

describe('EdgeChatContextProvider', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('canHandle', () => {
    it('非 agent-session 主题返回 true', () => {
      expect(edgeChatContextProvider.canHandle('edge-123')).toBe(true);
    });

    it('agent-session: 前缀的主题返回 false', () => {
      expect(edgeChatContextProvider.canHandle('agent-session:abc')).toBe(false);
    });
  });

  describe('name', () => {
    it('Provider name 为 edge', () => {
      expect(edgeChatContextProvider.name).toBe('edge');
    });
  });

  describe('prepareDispatch', () => {
    it('非 submit-message trigger 抛出错误', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        ...baseReq,
        // info 测试非法 trigger（类型断言绕过编译检查）
        trigger: 'continue' as 'submit-message',
      };

      await expect(
        edgeChatContextProvider.prepareDispatch(subscriber, req, {
          hasLiveStream: false,
        }),
      ).rejects.toThrow(/Edge AI only supports 'submit-message'/);
    });

    it('hasLiveStream=true 时走 inject 分支返回空 models', async () => {
      const subscriber = createSubscriber();

      const prepared = await edgeChatContextProvider.prepareDispatch(
        subscriber,
        baseReq,
        { hasLiveStream: true },
      );

      // info models 为空（不启动新 model，仅注册 listener 复用现有流）
      expect(prepared.models).toHaveLength(0);
      // info listeners 包含 subscriber
      expect(prepared.listeners).toContain(subscriber);
      // info isMultiModel 为 false
      expect(prepared.isMultiModel).toBe(false);
      // info 无 pendingSteerUserMessageId
      expect(prepared.pendingSteerUserMessageId).toBeUndefined();
    });

    it('hasLiveStream=false 时走正常启动分支', async () => {
      const subscriber = createSubscriber();

      const prepared = await edgeChatContextProvider.prepareDispatch(
        subscriber,
        baseReq,
        { hasLiveStream: false },
      );

      // info 非 inject 分支返回一个 model
      expect(prepared.models).toHaveLength(1);
      expect(prepared.models[0].executionId).toBe('default');
      // info P1-D: 非 inject 分支应设置 siblingsGroupId（单模型场景）
      expect(prepared.siblingsGroupId).toBeDefined();
      expect(typeof prepared.siblingsGroupId).toBe('number');
    });

    it('返回正确的 prepared 结构', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        ...baseReq,
        edgeParams: {
          modelId: 'test-model',
          temperature: 0.7,
          maxTokens: 1000,
        },
      };

      const prepared = await edgeChatContextProvider.prepareDispatch(
        subscriber,
        req,
        { hasLiveStream: false },
      );

      // info topicId 正确
      expect(prepared.topicId).toBe(req.topicId);
      // info models 包含一个执行单元
      expect(prepared.models).toHaveLength(1);
      // info executionId 为 default
      expect(prepared.models[0].executionId).toBe('default');
      // info modelId 从 edgeParams.modelId 提取
      expect(prepared.models[0].modelId).toBe('test-model');
      // info 有 start 函数
      expect(typeof prepared.models[0].start).toBe('function');
      // info listeners 包含 subscriber
      expect(prepared.listeners).toContain(subscriber);
      // info isMultiModel 为 false
      expect(prepared.isMultiModel).toBe(false);
      // info 无 pendingSteerUserMessageId
      expect(prepared.pendingSteerUserMessageId).toBeUndefined();
    });

    it('无 modelId 时使用默认值 edge-ai', async () => {
      const subscriber = createSubscriber();

      const prepared = await edgeChatContextProvider.prepareDispatch(
        subscriber,
        baseReq,
        { hasLiveStream: false },
      );

      expect(prepared.models[0].modelId).toBe('edge-ai');
    });

    it('解析 edgeParams 中的各种参数', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        ...baseReq,
        edgeParams: {
          elementContext: { selector: '#btn' },
          pageContext: { url: 'http://example.com' },
          skillFilter: ['skill1'],
          tabUrl: 'http://tab.com',
          conversationId: 'conv-1',
          permissionMode: 'auto',
          sessionStatus: 'active',
          modelId: 'gpt-4',
          temperature: 0.5,
          maxTokens: 2000,
          reasoningEffort: 'high',
        },
      };

      const prepared = await edgeChatContextProvider.prepareDispatch(
        subscriber,
        req,
        { hasLiveStream: false },
      );

      // info 验证 prepared 正确构造
      expect(prepared.models[0].modelId).toBe('gpt-4');
      // info start 函数会调用 agent.chat，验证参数需要执行 start
      mockAgent.chat.mockReturnValue(
        createMockAsyncGenerator([{ type: 'done' }]),
      );

      await prepared.models[0].start();

      // info 验证 agent.chat 被调用，且参数包含正确字段
      const chatCall = mockAgent.chat.mock.calls[0][0];
      expect(chatCall.message).toBe('hello');
      expect(chatCall.elementContext).toEqual({ selector: '#btn' });
      expect(chatCall.pageContext).toEqual({ url: 'http://example.com' });
      expect(chatCall.skillFilter).toEqual(['skill1']);
      expect(chatCall.tabUrl).toBe('http://tab.com');
      expect(chatCall.conversationId).toBe('conv-1');
      expect(chatCall.permissionMode).toBe('auto');
      expect(chatCall.sessionStatus).toBe('active');
      expect(chatCall.modelId).toBe('gpt-4');
      expect(chatCall.temperature).toBe(0.5);
      expect(chatCall.maxTokens).toBe(2000);
      expect(chatCall.reasoningEffort).toBe('high');
    });

    it('start 函数正常完成时显示和移除遮罩', async () => {
      const subscriber = createSubscriber();
      const prepared = await edgeChatContextProvider.prepareDispatch(
        subscriber,
        baseReq,
        { hasLiveStream: false },
      );

      mockAgent.chat.mockReturnValue(
        createMockAsyncGenerator([{ type: 'done' }]),
      );

      await prepared.models[0].start();

      // info 应显示遮罩
      expect(mockEdgeIpcBridge.setMask).toHaveBeenCalledWith('edge-test-123', true);
      // info 应移除遮罩
      expect(mockEdgeIpcBridge.setMask).toHaveBeenCalledWith('edge-test-123', false);
      // info 应清除高亮
      expect(mockEdgeIpcBridge.clearHighlight).toHaveBeenCalledWith('edge-test-123');
    });

    it('start 函数流错误时仍移除遮罩', async () => {
      const subscriber = createSubscriber();
      const prepared = await edgeChatContextProvider.prepareDispatch(
        subscriber,
        baseReq,
        { hasLiveStream: false },
      );

      mockAgent.chat.mockImplementation(() => {
        throw new Error('agent chat error');
      });

      await prepared.models[0].start();

      // info 应显示遮罩
      expect(mockEdgeIpcBridge.setMask).toHaveBeenCalledWith('edge-test-123', true);
      // info 应移除遮罩（finally 块）
      expect(mockEdgeIpcBridge.setMask).toHaveBeenCalledWith('edge-test-123', false);
    });

    it('start 函数处理工具审批请求', async () => {
      const subscriber = createSubscriber();
      const prepared = await edgeChatContextProvider.prepareDispatch(
        subscriber,
        baseReq,
        { hasLiveStream: false },
      );

      // info 第一次 chat 返回审批请求，第二次返回 done
      mockAgent.chat
        .mockReturnValueOnce(
          createMockAsyncGenerator([
            { type: 'tool-approval-request', toolName: 'test-tool', providerMetadata: { args: { x: 1 } } },
          ]),
        )
        .mockReturnValueOnce(
          createMockAsyncGenerator([{ type: 'done' }]),
        );

      // info mock 审批通过（registerApprovalWaiter 来自顶部 import 的 mock 版本）
      (registerApprovalWaiter as unknown as jest.Mock).mockResolvedValue({
        approved: true,
        updatedInput: undefined,
      });

      // info mock 工具执行返回继续消息
      (executeToolAndBuildResumeMessage as unknown as jest.Mock).mockResolvedValue('continue message');

      await prepared.models[0].start();

      // info 应调用审批等待
      expect(registerApprovalWaiter).toHaveBeenCalled();
      // info 应调用工具执行
      expect(executeToolAndBuildResumeMessage).toHaveBeenCalled();
      // info 应调用 markToolApproved
      expect(markToolApproved).toHaveBeenCalledWith('edge-test-123', 'test-tool');
    });

    it('start 函数审批被拒绝时终止对话', async () => {
      const subscriber = createSubscriber();
      const prepared = await edgeChatContextProvider.prepareDispatch(
        subscriber,
        baseReq,
        { hasLiveStream: false },
      );

      mockAgent.chat.mockReturnValueOnce(
        createMockAsyncGenerator([
          { type: 'tool-approval-request', toolName: 'test-tool', providerMetadata: { args: {} } },
        ]),
      );

      (registerApprovalWaiter as unknown as jest.Mock).mockResolvedValue({
        approved: false,
        updatedInput: undefined,
      });

      await prepared.models[0].start();

      // info 审批被拒绝，不应调用工具执行
      expect(executeToolAndBuildResumeMessage).not.toHaveBeenCalled();
    });

    it('reasoningEffort 从 req 优先于 edgeParams 提取', async () => {
      const subscriber = createSubscriber();
      const req: UnifiedStreamRequest = {
        ...baseReq,
        reasoningEffort: 'high',
        edgeParams: {
          reasoningEffort: 'low',
        },
      };

      const prepared = await edgeChatContextProvider.prepareDispatch(
        subscriber,
        req,
        { hasLiveStream: false },
      );

      mockAgent.chat.mockReturnValue(
        createMockAsyncGenerator([{ type: 'done' }]),
      );

      await prepared.models[0].start();

      const chatCall = mockAgent.chat.mock.calls[0][0];
      // info req.reasoningEffort 优先
      expect(chatCall.reasoningEffort).toBe('high');
    });
  });
});
