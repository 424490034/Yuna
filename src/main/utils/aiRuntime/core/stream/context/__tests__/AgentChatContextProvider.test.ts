/**
 * @jest-environment node
 */
// info AgentChatContextProvider 单元测试
// info 测试 canHandle / prepareDispatch（busy 分支 steer 入队 + 非 busy 分支 beginTurn）

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock AgentSessionRuntimeService
const mockService = {
  isSessionBusy: jest.fn(),
  enqueueUserMessage: jest.fn(),
  beginTurn: jest.fn(),
  openTurnStream: jest.fn(),
};

jest.mock('../../../../agentSession/AgentSessionRuntimeService', () => ({
  getAgentSessionRuntimeService: jest.fn(() => mockService),
}));

// info mock topic 工具函数
jest.mock('../../../../agentSession/topic', () => ({
  isAgentSessionTopic: jest.fn(
    (topicId: string) => topicId.startsWith('agent-session:'),
  ),
  extractAgentSessionId: jest.fn((topicId: string) =>
    topicId.replace('agent-session:', ''),
  ),
}));

// info mock StreamManager 单例
const mockStreamManager = {
  broadcastChunk: jest.fn(),
  broadcastDone: jest.fn(),
  broadcastError: jest.fn(),
};

jest.mock('../../index', () => ({
  getStreamManager: jest.fn(() => mockStreamManager),
}));

import { agentChatContextProvider } from '../AgentChatContextProvider';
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

// info 基础请求体
const baseReq: UnifiedStreamRequest = {
  topicId: 'agent-session:test-session',
  trigger: 'submit-message',
  userMessage: 'hello',
  agentSessionParams: {
    agentId: 'test-agent',
    agentType: 'claudeCode',
  },
};

describe('AgentChatContextProvider', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('canHandle', () => {
    it('agent-session: 前缀的主题返回 true', () => {
      expect(agentChatContextProvider.canHandle('agent-session:abc')).toBe(true);
    });

    it('非 agent-session: 前缀的主题返回 false', () => {
      expect(agentChatContextProvider.canHandle('edge-123')).toBe(false);
    });
  });

  describe('prepareDispatch', () => {
    it('submit-message trigger 不抛出错误', async () => {
      const subscriber = createSubscriber();
      mockService.isSessionBusy.mockReturnValue(false);
      mockService.beginTurn.mockReturnValue({
        turnId: 'turn-valid',
        abortController: new AbortController(),
      });

      const prepared = await agentChatContextProvider.prepareDispatch(
        subscriber,
        baseReq,
      );

      // info 正常返回 prepared 对象
      expect(prepared).toBeDefined();
      expect(prepared.topicId).toBe(baseReq.topicId);
    });

    it('busy 时走 steer 入队分支', async () => {
      const subscriber = createSubscriber();
      mockService.isSessionBusy.mockReturnValue(true);

      const prepared = await agentChatContextProvider.prepareDispatch(
        subscriber,
        baseReq,
      );

      // info 应调用 enqueueUserMessage
      expect(mockService.enqueueUserMessage).toHaveBeenCalledWith(
        'test-session',
        'hello',
      );
      // info 不应调用 beginTurn
      expect(mockService.beginTurn).not.toHaveBeenCalled();
      // info models 为空（enqueue-only）
      expect(prepared.models).toHaveLength(0);
      // info 设置 pendingSteerUserMessageId
      expect(prepared.pendingSteerUserMessageId).toBeDefined();
      // info 设置 userMessageId
      expect(prepared.userMessageId).toBe(prepared.pendingSteerUserMessageId);
      // info listeners 包含 subscriber
      expect(prepared.listeners).toContain(subscriber);
    });

    // info P1-D: busy 分支应捕获 pendingSteerReasoningEffort
    it('busy 分支捕获 pendingSteerReasoningEffort', async () => {
      const subscriber = createSubscriber();
      mockService.isSessionBusy.mockReturnValue(true);

      const req: UnifiedStreamRequest = {
        ...baseReq,
        reasoningEffort: 'high',
      };

      const prepared = await agentChatContextProvider.prepareDispatch(
        subscriber,
        req,
      );

      // info steer 分支应透传 req.reasoningEffort 到 pendingSteerReasoningEffort
      expect(prepared.pendingSteerReasoningEffort).toBe('high');
    });

    // info P1-D: 无 reasoningEffort 时 pendingSteerReasoningEffort 为 undefined
    it('busy 分支无 reasoningEffort 时 pendingSteerReasoningEffort 为 undefined', async () => {
      const subscriber = createSubscriber();
      mockService.isSessionBusy.mockReturnValue(true);

      const prepared = await agentChatContextProvider.prepareDispatch(
        subscriber,
        baseReq,
      );

      expect(prepared.pendingSteerReasoningEffort).toBeUndefined();
    });

    it('非 busy 时走 beginTurn 分支', async () => {
      const subscriber = createSubscriber();
      mockService.isSessionBusy.mockReturnValue(false);
      mockService.beginTurn.mockReturnValue({
        turnId: 'turn-1',
        abortController: new AbortController(),
      });

      const prepared = await agentChatContextProvider.prepareDispatch(
        subscriber,
        baseReq,
      );

      // info 应调用 beginTurn
      expect(mockService.beginTurn).toHaveBeenCalledWith({
        sessionId: 'test-session',
        topicId: baseReq.topicId,
        agentId: 'test-agent',
        agentType: 'claudeCode',
        userMessage: 'hello',
      });
      // info 不应调用 enqueueUserMessage
      expect(mockService.enqueueUserMessage).not.toHaveBeenCalled();
      // info models 包含一个执行单元
      expect(prepared.models).toHaveLength(1);
      // info 执行单元 ID 为 agent-turn-<turnId>
      expect(prepared.models[0].executionId).toBe('agent-turn-turn-1');
      // info modelId 为 agentId
      expect(prepared.models[0].modelId).toBe('test-agent');
      // info 有 start 函数
      expect(typeof prepared.models[0].start).toBe('function');
      // info 有 abortController
      expect(prepared.models[0].abortController).toBeDefined();
      // info 无 pendingSteerUserMessageId
      expect(prepared.pendingSteerUserMessageId).toBeUndefined();
      // info P1-D: 非 busy 分支应设置 siblingsGroupId（单模型场景）
      expect(prepared.siblingsGroupId).toBeDefined();
      expect(typeof prepared.siblingsGroupId).toBe('number');
    });

    it('非 busy 分支无 agentId 时使用默认值', async () => {
      const subscriber = createSubscriber();
      mockService.isSessionBusy.mockReturnValue(false);
      mockService.beginTurn.mockReturnValue({
        turnId: 'turn-2',
        abortController: new AbortController(),
      });

      const reqWithoutAgentId: UnifiedStreamRequest = {
        topicId: 'agent-session:test-session',
        trigger: 'submit-message',
        userMessage: 'hello',
      };

      const prepared = await agentChatContextProvider.prepareDispatch(
        subscriber,
        reqWithoutAgentId,
      );

      // info beginTurn 的 agentId 为空字符串
      expect(mockService.beginTurn).toHaveBeenCalledWith(
        expect.objectContaining({
          agentId: '',
          agentType: 'claudeCode',
        }),
      );
      // info modelId 为默认值 agent-session
      expect(prepared.models[0].modelId).toBe('agent-session');
    });

    it('start 函数消费流并广播 chunk', async () => {
      const subscriber = createSubscriber();
      mockService.isSessionBusy.mockReturnValue(false);
      mockService.beginTurn.mockReturnValue({
        turnId: 'turn-3',
        abortController: new AbortController(),
      });

      // info 构造 mock ReadableStream
      const chunks = [
        { type: 'text-delta', delta: 'hello' },
        { type: 'text-delta', delta: ' world' },
      ];
      const mockStream = new ReadableStream({
        start(controller) {
          for (const chunk of chunks) {
            controller.enqueue(chunk);
          }
          controller.close();
        },
      });
      mockService.openTurnStream.mockReturnValue(mockStream);

      const prepared = await agentChatContextProvider.prepareDispatch(
        subscriber,
        baseReq,
      );

      // info 调用 start 函数
      await prepared.models[0].start();

      // info 应调用 openTurnStream
      expect(mockService.openTurnStream).toHaveBeenCalledWith('test-session');
      // info 应广播 chunk（text-delta 转换为 ChatChunk）
      expect(mockStreamManager.broadcastChunk).toHaveBeenCalledTimes(2);
      // info 应广播 done
      expect(mockStreamManager.broadcastDone).toHaveBeenCalledTimes(1);
    });

    it('start 函数流错误时广播 error', async () => {
      const subscriber = createSubscriber();
      mockService.isSessionBusy.mockReturnValue(false);
      mockService.beginTurn.mockReturnValue({
        turnId: 'turn-4',
        abortController: new AbortController(),
      });

      // info 构造会报错的 mock ReadableStream（通过 controller.error 传递错误）
      const mockStream = new ReadableStream({
        start(controller) {
          controller.error(new Error('stream error'));
        },
      });
      mockService.openTurnStream.mockReturnValue(mockStream);

      const prepared = await agentChatContextProvider.prepareDispatch(
        subscriber,
        baseReq,
      );

      // info 调用 start 函数
      await prepared.models[0].start();

      // info 应广播 error
      expect(mockStreamManager.broadcastError).toHaveBeenCalledTimes(1);
      // info 不应广播 done
      expect(mockStreamManager.broadcastDone).not.toHaveBeenCalled();
    });
  });

  describe('name', () => {
    it('Provider name 为 agent-session', () => {
      expect(agentChatContextProvider.name).toBe('agent-session');
    });
  });
});
