/**
 * @jest-environment node
 */
// info P0-B: StreamManager Steer 继续队列测试
// info 覆盖入队 / 调度 / 消费 / 失败处理 / 链式触发 / abort 委托

// info mock logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock AgentSessionRuntimeService（避免循环依赖 + 隔离测试）
const mockAbortPendingTurn = jest.fn();
jest.mock('../../../agentSession/AgentSessionRuntimeService', () => ({
  getAgentSessionRuntimeService: () => ({
    abortPendingTurn: mockAbortPendingTurn,
  }),
}));

import { StreamManager } from '../StreamManager';
import type { StreamListener, StreamDonePayload } from '../types';

// info 创建 mock listener
const createListener = (id: string, kind: 'ipc' | 'sse' | 'persistence' = 'ipc'): StreamListener => ({
  id,
  kind,
  onChunk: jest.fn(),
  onDone: jest.fn(),
  onPaused: jest.fn(),
  onError: jest.fn(),
  isAlive: jest.fn(() => true),
});

// info 初始化一个活跃流（streaming 状态）
function seedStreamingStream(
  manager: StreamManager,
  topicId: string,
  executionId: string = 'exec-1',
): void {
  manager.createStream(topicId);
  manager.createExecution(topicId, executionId);
  manager.updateStatus(topicId, 'streaming');
}

// info 工具：等待微任务队列排空（scheduleNextChatTurn 用 queueMicrotask）
// info startNextChatTurn 是 async，内部 await handler 会产生多层微任务，需要 setTimeout(0) 确保
async function flushMicrotasks(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('P0-B: StreamManager Steer 继续队列', () => {
  let manager: StreamManager;

  beforeEach(() => {
    jest.clearAllMocks();
    manager = new StreamManager({ backgroundMode: 'keep' });
  });

  describe('hasPendingSteer', () => {
    it('无队列时返回 false', () => {
      expect(manager.hasPendingSteer('topic-1')).toBe(false);
    });

    it('入队后返回 true', () => {
      seedStreamingStream(manager, 'topic-1');
      manager.enqueuePendingSteer('topic-1', 'msg-1');
      expect(manager.hasPendingSteer('topic-1')).toBe(true);
    });

    it('清空队列后返回 false', () => {
      seedStreamingStream(manager, 'topic-1');
      manager.enqueuePendingSteer('topic-1', 'msg-1');
      manager.dropPendingSteers('topic-1');
      expect(manager.hasPendingSteer('topic-1')).toBe(false);
    });
  });

  describe('enqueuePendingSteer 状态分支', () => {
    it('活跃流（streaming）入队但不立即调度', () => {
      seedStreamingStream(manager, 'topic-1');
      const handler = jest.fn().mockResolvedValue(undefined);
      manager.setSteerContinuationHandler(handler);

      manager.enqueuePendingSteer('topic-1', 'msg-1');
      expect(manager.hasPendingSteer('topic-1')).toBe(true);

      // info 活跃流不应立即调用 handler
      expect(handler).not.toHaveBeenCalled();
    });

    it('done 状态入队并立即调度', async () => {
      // info 创建 done 状态的流
      manager.createStream('topic-1');
      manager.updateStatus('topic-1', 'done');

      const handler = jest.fn().mockResolvedValue(undefined);
      manager.setSteerContinuationHandler(handler);

      manager.enqueuePendingSteer('topic-1', 'msg-1');
      await flushMicrotasks();

      // info done 状态应立即调度 handler（carriedListeners：done 旧流捕获，无 ipc listener 时空数组）
      expect(handler).toHaveBeenCalledWith(
        'topic-1',
        'msg-1',
        undefined,
        expect.any(Array),
      );
    });

    it('无流时入队并立即调度', async () => {
      const handler = jest.fn().mockResolvedValue(undefined);
      manager.setSteerContinuationHandler(handler);

      manager.enqueuePendingSteer('topic-1', 'msg-1');
      await flushMicrotasks();

      // info 无流时 carriedListeners 为 undefined（4 参调用）
      expect(handler).toHaveBeenCalledWith(
        'topic-1',
        'msg-1',
        undefined,
        undefined,
      );
    });

    it('awaiting-approval 入队但不调度', async () => {
      manager.createStream('topic-1');
      manager.updateStatus('topic-1', 'awaiting-approval');

      const handler = jest.fn().mockResolvedValue(undefined);
      manager.setSteerContinuationHandler(handler);

      manager.enqueuePendingSteer('topic-1', 'msg-1');
      await flushMicrotasks();

      // info awaiting-approval 不应调度，等审批通过后的延续消费
      expect(handler).not.toHaveBeenCalled();
      expect(manager.hasPendingSteer('topic-1')).toBe(true);
    });

    it('aborted 状态丢弃 steer', async () => {
      manager.createStream('topic-1');
      manager.updateStatus('topic-1', 'aborted');

      const handler = jest.fn().mockResolvedValue(undefined);
      manager.setSteerContinuationHandler(handler);

      manager.enqueuePendingSteer('topic-1', 'msg-1');
      await flushMicrotasks();

      // info aborted 状态丢弃，不入队不调度
      expect(handler).not.toHaveBeenCalled();
      expect(manager.hasPendingSteer('topic-1')).toBe(false);
    });

    it('error 状态丢弃 steer', async () => {
      manager.createStream('topic-1');
      manager.updateStatus('topic-1', 'error');

      const handler = jest.fn().mockResolvedValue(undefined);
      manager.setSteerContinuationHandler(handler);

      manager.enqueuePendingSteer('topic-1', 'msg-1');
      await flushMicrotasks();

      expect(handler).not.toHaveBeenCalled();
      expect(manager.hasPendingSteer('topic-1')).toBe(false);
    });

    it('支持多个 steer 入队', () => {
      seedStreamingStream(manager, 'topic-1');
      manager.enqueuePendingSteer('topic-1', 'msg-1', 'high');
      manager.enqueuePendingSteer('topic-1', 'msg-2', 'low');

      expect(manager.hasPendingSteer('topic-1')).toBe(true);
    });
  });

  describe('dropPendingSteers', () => {
    it('清空队列', () => {
      seedStreamingStream(manager, 'topic-1');
      manager.enqueuePendingSteer('topic-1', 'msg-1');
      manager.enqueuePendingSteer('topic-1', 'msg-2');

      manager.dropPendingSteers('topic-1', 'aborted');

      expect(manager.hasPendingSteer('topic-1')).toBe(false);
    });

    it('无队列时 no-op', () => {
      expect(() => manager.dropPendingSteers('topic-1', 'aborted')).not.toThrow();
    });
  });

  describe('setSteerContinuationHandler', () => {
    it('未注册 handler 时丢弃 steer 并告警', async () => {
      // info done 状态触发立即调度
      manager.createStream('topic-1');
      manager.updateStatus('topic-1', 'done');

      // info 不设置 handler
      manager.enqueuePendingSteer('topic-1', 'msg-1');
      await flushMicrotasks();

      // info steer 应被丢弃
      expect(manager.hasPendingSteer('topic-1')).toBe(false);
    });

    it('handler 抛出异常时触发 failChatContinuation', async () => {
      manager.createStream('topic-1');
      manager.createExecution('topic-1', 'exec-1');
      manager.updateStatus('topic-1', 'done');

      // info 注册一个会抛异常的 listener 验证 failChatContinuation 通知
      const listener = createListener('listener-1');
      manager.addListener('topic-1', listener);

      const handler = jest.fn().mockRejectedValue(new Error('handler failed'));
      manager.setSteerContinuationHandler(handler);

      manager.enqueuePendingSteer('topic-1', 'msg-1');
      await flushMicrotasks();

      // info handler 被调用（carriedListeners 为空数组：done 旧流无 ipc listener）
      expect(handler).toHaveBeenCalledWith(
        'topic-1',
        'msg-1',
        undefined,
        expect.any(Array),
      );
      // info listener 收到 onError
      expect(listener.onError).toHaveBeenCalled();
      // info 队列被清空
      expect(manager.hasPendingSteer('topic-1')).toBe(false);
    });
  });

  describe('scheduleNextChatTurn 去重', () => {
    it('同一 topic 重复入队时去重保证不重复调度', async () => {
      manager.createStream('topic-1');
      manager.updateStatus('topic-1', 'done');

      const handler = jest.fn().mockResolvedValue(undefined);
      manager.setSteerContinuationHandler(handler);

      // info 连续两次入队（done 状态会触发调度）
      manager.enqueuePendingSteer('topic-1', 'msg-1');
      manager.enqueuePendingSteer('topic-1', 'msg-2');
      await flushMicrotasks();

      // info 去重保证同一微任务批次内只调度一次，消费队列头 msg-1
      expect(handler).toHaveBeenCalledTimes(1);
      expect(handler).toHaveBeenCalledWith(
        'topic-1',
        'msg-1',
        undefined,
        expect.any(Array),
      );
      // info msg-2 仍在队列，等待新一轮 broadcastDone 触发链式调度
      expect(manager.hasPendingSteer('topic-1')).toBe(true);
    });
  });

  describe('broadcastDone 链式调度', () => {
    it('干净 done 且有 pending steer 时触发链式调度', async () => {
      seedStreamingStream(manager, 'topic-1', 'exec-1');

      const handler = jest.fn().mockResolvedValue(undefined);
      manager.setSteerContinuationHandler(handler);

      // info 活跃流时入队（不立即调度）
      manager.enqueuePendingSteer('topic-1', 'msg-1');

      // info 流完成 -> 触发链式调度
      const payload: StreamDonePayload = {
        topicId: 'topic-1',
        executionId: 'exec-1',
        finalMessage: { role: 'assistant', content: 'done' },
      };
      await manager.broadcastDone('topic-1', payload);
      await flushMicrotasks();

      // info handler 被调用（carriedListeners 为空数组：旧流无 ipc listener）
      expect(handler).toHaveBeenCalledWith(
        'topic-1',
        'msg-1',
        undefined,
        expect.any(Array),
      );
    });

    it('干净 done 无 pending steer 时不调度', async () => {
      seedStreamingStream(manager, 'topic-1', 'exec-1');

      const handler = jest.fn().mockResolvedValue(undefined);
      manager.setSteerContinuationHandler(handler);

      const payload: StreamDonePayload = {
        topicId: 'topic-1',
        executionId: 'exec-1',
        finalMessage: { role: 'assistant', content: 'done' },
      };
      await manager.broadcastDone('topic-1', payload);
      await flushMicrotasks();

      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe('broadcastError 丢弃 steer', () => {
    it('错误终态时清空 steer 队列', async () => {
      seedStreamingStream(manager, 'topic-1', 'exec-1');
      manager.enqueuePendingSteer('topic-1', 'msg-1');

      await manager.broadcastError('topic-1', {
        topicId: 'topic-1',
        executionId: 'exec-1',
        error: new Error('stream failed'),
      });

      expect(manager.hasPendingSteer('topic-1')).toBe(false);
    });
  });

  describe('broadcastPaused 丢弃 steer', () => {
    it('中止终态时清空 steer 队列', async () => {
      seedStreamingStream(manager, 'topic-1', 'exec-1');
      manager.enqueuePendingSteer('topic-1', 'msg-1');

      await manager.broadcastPaused('topic-1', {
        topicId: 'topic-1',
        executionId: 'exec-1',
        finalMessage: { role: 'assistant', content: '' },
      });

      expect(manager.hasPendingSteer('topic-1')).toBe(false);
    });
  });

  describe('abort 委托 Agent Session', () => {
    it('Agent Session topic 无活跃流时委托 abortPendingTurn', async () => {
      // info 不创建流，模拟 Agent Session 无活跃流
      manager.abort('agent-session:abc-123', 'user-requested');

      // info abort 内部用动态 import 异步委托，需等待
      await flushMicrotasks();

      expect(mockAbortPendingTurn).toHaveBeenCalledWith('abc-123', 'user-requested');
    });

    it('Agent Session topic 有活跃流时正常中止不委托', () => {
      seedStreamingStream(manager, 'agent-session:abc-123', 'exec-1');

      manager.abort('agent-session:abc-123', 'user-requested');

      // info 有活跃流时不委托
      expect(mockAbortPendingTurn).not.toHaveBeenCalled();
      // info 流状态变为 aborted
      const stream = manager.getStream('agent-session:abc-123');
      expect(stream?.status).toBe('aborted');
    });

    it('非 Agent Session topic 无活跃流时不委托', async () => {
      manager.abort('edge-topic-1', 'user-requested');
      await flushMicrotasks();

      expect(mockAbortPendingTurn).not.toHaveBeenCalled();
    });
  });

  describe('startNextChatTurn evict 与 carried listeners（D10）', () => {
    it('done 旧流被 evict 后才调用 handler', async () => {
      manager.createStream('topic-1');
      manager.updateStatus('topic-1', 'done');
      expect(manager.getStream('topic-1')).toBeDefined();

      const handler = jest.fn().mockResolvedValue(undefined);
      manager.setSteerContinuationHandler(handler);

      manager.enqueuePendingSteer('topic-1', 'msg-1');
      await flushMicrotasks();

      // info handler 已调用，且旧流已被 evict（createStream 幂等会返回 done 旧流，必须先清）
      expect(handler).toHaveBeenCalled();
      expect(manager.getStream('topic-1')).toBeUndefined();
    });

    it('carriedListeners 仅携带 ipc listener（对齐 cherry isRendererListener）', async () => {
      manager.createStream('topic-1');
      manager.updateStatus('topic-1', 'done');

      const ipcListener = createListener('ipc-1', 'ipc');
      const sseListener = createListener('sse-1', 'sse');
      const persistListener = createListener('persist-1', 'persistence');
      manager.addListener('topic-1', ipcListener);
      manager.addListener('topic-1', sseListener);
      manager.addListener('topic-1', persistListener);

      let receivedListeners: StreamListener[] | undefined;
      const handler = jest.fn(
        async (
          _topicId: string,
          _userMessageId: string,
          _reasoningEffort?: string,
          carried?: StreamListener[],
        ) => {
          receivedListeners = carried;
        },
      );
      manager.setSteerContinuationHandler(handler);

      manager.enqueuePendingSteer('topic-1', 'msg-1');
      await flushMicrotasks();

      expect(receivedListeners).toBeDefined();
      expect(receivedListeners).toHaveLength(1);
      expect(receivedListeners?.[0].id).toBe('ipc-1');
    });

    it('handler 抛错时 failChatContinuation 仍通知 carried listener（evict 后引用保持）', async () => {
      manager.createStream('topic-1');
      manager.createExecution('topic-1', 'exec-1');
      manager.updateStatus('topic-1', 'done');

      const ipcListener = createListener('ipc-1', 'ipc');
      manager.addListener('topic-1', ipcListener);

      const handler = jest.fn().mockRejectedValue(new Error('handler failed'));
      manager.setSteerContinuationHandler(handler);

      manager.enqueuePendingSteer('topic-1', 'msg-1');
      await flushMicrotasks();

      // info evict 后旧流引用仍被 failChatContinuation 用于通知
      expect(ipcListener.onError).toHaveBeenCalled();
      // info 队列清空
      expect(manager.hasPendingSteer('topic-1')).toBe(false);
    });
  });
});
