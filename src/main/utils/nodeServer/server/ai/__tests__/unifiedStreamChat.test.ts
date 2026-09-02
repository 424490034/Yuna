/**
 * @jest-environment node
 */
// info unifiedStreamChat 单元测试
// info 测试 handleUnifiedStreamChat / handleUnifiedAbort

// info mock logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock IpcWebContentsListener
const mockIpcListener = {
  id: 'test-ipc-listener',
  kind: 'ipc' as const,
  onChunk: jest.fn(),
  onDone: jest.fn(),
  onPaused: jest.fn(),
  onError: jest.fn(),
  isAlive: jest.fn(() => true),
};

jest.mock('../../../../aiRuntime/core/stream/listeners/IpcWebContentsListener', () => ({
  IpcWebContentsListener: jest.fn(() => mockIpcListener),
}));

// info mock StreamManager 单例
const mockStreamManager = {
  addListener: jest.fn(),
  setStreamCreator: jest.fn(),
  dispatch: jest.fn(),
  abort: jest.fn(),
};

jest.mock('../../../../aiRuntime/core/stream', () => ({
  getStreamManager: jest.fn(() => mockStreamManager),
}));

// info mock Edge steer 延续 handler 注册（注册逻辑由 edgeSteerContinuation.test.ts 独立覆盖）
// info 避免 import 拉入 dispatch → Provider 全依赖链破坏本文件 mock 边界
const mockRegisterEdgeSteer = jest.fn();
jest.mock('../../../../aiRuntime/core/stream/context/edgeSteerContinuation', () => ({
  registerEdgeSteerContinuation: mockRegisterEdgeSteer,
}));

import { handleUnifiedStreamChat, handleUnifiedAbort } from '../unifiedStreamChat';
import type { UnifiedStreamResponse } from '../../../../aiRuntime/core/stream/context/dispatch';

// info 创建 mock WebContents
const createMockWebContents = () =>
  ({
    id: 123,
  }) as unknown as import('electron').WebContents;

describe('unifiedStreamChat', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('handleUnifiedStreamChat', () => {
    it('创建 IPC 监听器并注册到 StreamManager', async () => {
      const webContents = createMockWebContents();
      mockStreamManager.dispatch.mockResolvedValue({
        topicId: 'test-topic',
        mode: 'started',
        executionIds: ['exec-1'],
      } as UnifiedStreamResponse);

      await handleUnifiedStreamChat(
        {
          topicId: 'test-topic',
          userMessage: 'hello',
        },
        webContents,
      );

      // info 应注册 listener
      expect(mockStreamManager.addListener).toHaveBeenCalledWith(
        'test-topic',
        mockIpcListener,
      );
      // info 应设置流创建者
      expect(mockStreamManager.setStreamCreator).toHaveBeenCalledWith(
        'test-topic',
        123,
      );
    });

    it('调用 StreamManager.dispatch 并返回结果', async () => {
      const webContents = createMockWebContents();
      const mockResponse: UnifiedStreamResponse = {
        topicId: 'test-topic',
        mode: 'started',
        executionIds: ['exec-1'],
      };
      mockStreamManager.dispatch.mockResolvedValue(mockResponse);

      const result = await handleUnifiedStreamChat(
        {
          topicId: 'test-topic',
          userMessage: 'hello',
        },
        webContents,
      );

      // info 应调用 dispatch
      expect(mockStreamManager.dispatch).toHaveBeenCalledWith(
        mockIpcListener,
        expect.objectContaining({
          topicId: 'test-topic',
          trigger: 'submit-message',
          userMessage: 'hello',
        }),
      );
      // info 返回结果 - 成功分支 { success: true, data }
      expect(result).toEqual({ success: true, data: mockResponse });
    });

    it('trigger 默认为 submit-message', async () => {
      const webContents = createMockWebContents();
      mockStreamManager.dispatch.mockResolvedValue({
        topicId: 'test-topic',
        mode: 'started',
        executionIds: [],
      });

      await handleUnifiedStreamChat(
        {
          topicId: 'test-topic',
          userMessage: 'hello',
        },
        webContents,
      );

      const dispatchCall = mockStreamManager.dispatch.mock.calls[0][1];
      expect(dispatchCall.trigger).toBe('submit-message');
    });

    it('传递 edgeParams 到 dispatch', async () => {
      const webContents = createMockWebContents();
      mockStreamManager.dispatch.mockResolvedValue({
        topicId: 'edge-topic',
        mode: 'started',
        executionIds: ['default'],
      });

      await handleUnifiedStreamChat(
        {
          topicId: 'edge-topic',
          userMessage: 'hello',
          edgeParams: {
            modelId: 'gpt-4',
            temperature: 0.7,
          },
        },
        webContents,
      );

      const dispatchCall = mockStreamManager.dispatch.mock.calls[0][1];
      expect(dispatchCall.edgeParams).toEqual({
        modelId: 'gpt-4',
        temperature: 0.7,
      });
    });

    it('传递 agentSessionParams 到 dispatch', async () => {
      const webContents = createMockWebContents();
      mockStreamManager.dispatch.mockResolvedValue({
        topicId: 'agent-session:test',
        mode: 'started',
        executionIds: ['agent-turn-1'],
      });

      await handleUnifiedStreamChat(
        {
          topicId: 'agent-session:test',
          userMessage: 'hello',
          agentSessionParams: {
            agentId: 'test-agent',
            agentType: 'claudeCode',
          },
        },
        webContents,
      );

      const dispatchCall = mockStreamManager.dispatch.mock.calls[0][1];
      expect(dispatchCall.agentSessionParams).toEqual({
        agentId: 'test-agent',
        agentType: 'claudeCode',
      });
    });

    it('传递 reasoningEffort 到 dispatch', async () => {
      const webContents = createMockWebContents();
      mockStreamManager.dispatch.mockResolvedValue({
        topicId: 'test-topic',
        mode: 'started',
        executionIds: ['default'],
      });

      await handleUnifiedStreamChat(
        {
          topicId: 'test-topic',
          userMessage: 'hello',
          reasoningEffort: 'high',
        },
        webContents,
      );

      const dispatchCall = mockStreamManager.dispatch.mock.calls[0][1];
      expect(dispatchCall.reasoningEffort).toBe('high');
    });

    it('dispatch 返回错误时透传 { success: false, error }', async () => {
      const webContents = createMockWebContents();
      // info dispatch 返回 UnifiedStreamError
      mockStreamManager.dispatch.mockResolvedValue({
        success: false,
        error: 'provider boom',
      });

      const result = await handleUnifiedStreamChat(
        {
          topicId: 'test-topic',
          userMessage: 'hello',
        },
        webContents,
      );

      // info 透传错误结构
      expect(result).toEqual({ success: false, error: 'provider boom' });
    });

    it('dispatch 抛出异常时返回 { success: false, error }', async () => {
      const webContents = createMockWebContents();
      mockStreamManager.dispatch.mockRejectedValue(new Error('unexpected'));

      const result = await handleUnifiedStreamChat(
        {
          topicId: 'test-topic',
          userMessage: 'hello',
        },
        webContents,
      );

      // info 兜底捕获异常转为结构化错误
      expect(result).toEqual({ success: false, error: 'unexpected' });
    });
  });

  describe('handleUnifiedAbort', () => {
    it('调用 StreamManager.abort 中止流', async () => {
      await handleUnifiedAbort('test-topic');

      expect(mockStreamManager.abort).toHaveBeenCalledWith(
        'test-topic',
        'user-requested',
      );
    });

    it('返回 ok: true', async () => {
      const result = await handleUnifiedAbort('test-topic');

      expect(result.data).toEqual({ ok: true });
    });
  });

  describe('模块加载副作用', () => {
    // 测试用例: 模块加载时注册 Edge steer 延续 handler（幂等由 edgeSteerContinuation 保证）
    it('加载时调用 registerEdgeSteerContinuation', () => {
      // info 模块加载期的调用记录会被外层 beforeEach 清除，此处重新加载模块验证副作用
      jest.resetModules();
      jest.mock('../../../../aiRuntime/core/stream/context/edgeSteerContinuation', () => ({
        registerEdgeSteerContinuation: mockRegisterEdgeSteer,
      }));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('../unifiedStreamChat');

      expect(mockRegisterEdgeSteer).toHaveBeenCalled();
    });
  });
});
