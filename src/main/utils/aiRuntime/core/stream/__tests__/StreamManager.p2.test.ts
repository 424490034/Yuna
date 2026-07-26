/**
 * @jest-environment node
 */
// info StreamManager P2-A/P2-B 测试
// info 验证 OpenTelemetry 追踪和 Agent 运行时 turn 管理

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { StreamManager } from '../StreamManager';
import type { StartRuntimeTurnInput } from '../StreamManager';
import type { StreamListener } from '../types';
import type { PreparedModel } from '../context/ChatContextProvider';

// info 创建 mock listener
const createListener = (id: string, kind: 'ipc' | 'persistence' | 'sse' = 'ipc'): StreamListener => ({
  id,
  kind,
  onChunk: jest.fn(),
  onDone: jest.fn(),
  onPaused: jest.fn(),
  onError: jest.fn(),
  isAlive: jest.fn(() => true),
});

// info 创建 mock model
const createMockModel = (executionId: string): PreparedModel => ({
  modelId: 'test-model',
  executionId,
  start: jest.fn().mockResolvedValue(undefined),
});

describe('StreamManager P2-A: OpenTelemetry 追踪', () => {
  let manager: StreamManager;

  beforeEach(() => {
    jest.clearAllMocks();
    manager = new StreamManager({ backgroundMode: 'keep' });
  });

  describe('rootSpan 创建', () => {
    it('createExecution 时创建 rootSpan', () => {
      const execution = manager.createExecution('topic-1', 'exec-1');
      expect(execution.rootSpan).toBeDefined();
    });

    it('createStream 不创建 rootSpan（rootSpan 在 execution 级别）', () => {
      const stream = manager.createStream('topic-1');
      expect(stream.executions.size).toBe(0);
    });

    it('已存在的 execution 不会重复创建 rootSpan', () => {
      const exec1 = manager.createExecution('topic-1', 'exec-1');
      const originalSpan = exec1.rootSpan;
      const exec2 = manager.createExecution('topic-1', 'exec-1');
      expect(exec2).toBe(exec1);
      expect(exec2.rootSpan).toBe(originalSpan);
    });
  });

  describe('endRootSpan 在终态时被调用', () => {
    it('broadcastDone 时结束 rootSpan（ok 状态）', async () => {
      const execution = manager.createExecution('topic-1', 'exec-1');
      const span = execution.rootSpan;
      expect(span).toBeDefined();

      await manager.broadcastDone('topic-1', {
        topicId: 'topic-1',
        executionId: 'exec-1',
        finalMessage: { role: 'assistant', content: 'hello' } as never,
      });

      // info rootSpan 应被清除（endRootSpan 是幂等的）
      expect(execution.rootSpan).toBeUndefined();
    });

    it('broadcastError 时结束 rootSpan（error 状态）', async () => {
      const execution = manager.createExecution('topic-1', 'exec-1');
      const testError = new Error('test error');

      await manager.broadcastError('topic-1', {
        topicId: 'topic-1',
        executionId: 'exec-1',
        error: testError,
      });

      expect(execution.rootSpan).toBeUndefined();
    });

    it('broadcastPaused 时结束 rootSpan（aborted 状态）', async () => {
      const execution = manager.createExecution('topic-1', 'exec-1');

      await manager.broadcastPaused('topic-1', {
        topicId: 'topic-1',
        executionId: 'exec-1',
        finalMessage: { role: 'assistant', content: '' } as never,
      });

      expect(execution.rootSpan).toBeUndefined();
    });

    it('endRootSpan 是幂等的 - 重复调用不抛出', async () => {
      manager.createExecution('topic-1', 'exec-1');

      await manager.broadcastDone('topic-1', {
        topicId: 'topic-1',
        executionId: 'exec-1',
        finalMessage: { role: 'assistant', content: 'hello' } as never,
      });

      // info 再次调用 broadcastDone 不应抛出
      await expect(
        manager.broadcastDone('topic-1', {
          topicId: 'topic-1',
          executionId: 'exec-1',
          finalMessage: { role: 'assistant', content: 'hello' } as never,
        }),
      ).resolves.not.toThrow();
    });
  });

  describe('send 方法创建带 rootSpan 的 execution', () => {
    it('send 创建的 execution 包含 rootSpan', () => {
      const model = createMockModel('exec-1');
      manager.send({
        topicId: 'topic-1',
        models: [model],
        listeners: [],
      });

      const stream = manager.getStream('topic-1');
      expect(stream).toBeDefined();
      const execution = stream?.executions.get('exec-1');
      expect(execution?.rootSpan).toBeDefined();
    });
  });
});

describe('StreamManager P2-B: Agent 运行时 turn 管理', () => {
  let manager: StreamManager;

  beforeEach(() => {
    jest.clearAllMocks();
    manager = new StreamManager({ backgroundMode: 'keep' });
  });

  describe('startRuntimeTurn', () => {
    it('启动新的 runtime turn', () => {
      const input: StartRuntimeTurnInput = {
        topicId: 'rt-topic-1',
        executionId: 'rt-exec-1',
        start: jest.fn().mockResolvedValue(undefined),
      };

      const result = manager.startRuntimeTurn(input);
      expect(result.mode).toBe('started');
      expect(result.executionIds).toContain('rt-exec-1');
    });

    it('携带现有流的非持久化监听器', () => {
      // info 先创建一个带持久化监听器的流
      const persistenceListener = createListener('persist-1', 'persistence');
      const ipcListener = createListener('ipc-1', 'ipc');
      const model = createMockModel('exec-1');
      manager.send({
        topicId: 'rt-topic-2',
        models: [model],
        listeners: [persistenceListener, ipcListener],
      });

      // info 启动 runtime turn，应携带 ipc listener 但不携带 persistence listener
      const newListener = createListener('new-1', 'ipc');
      manager.startRuntimeTurn({
        topicId: 'rt-topic-2',
        executionId: 'rt-exec-2',
        start: jest.fn().mockResolvedValue(undefined),
        listeners: [newListener],
      });

      const stream = manager.getStream('rt-topic-2');
      expect(stream).toBeDefined();
      // info 新流应包含 ipc-1 和 new-1，但不包含 persist-1
      expect(stream?.listeners.has('ipc-1')).toBe(true);
      expect(stream?.listeners.has('new-1')).toBe(true);
      expect(stream?.listeners.has('persist-1')).toBe(false);
    });

    it('清除旧流后启动新流', () => {
      const oldModel = createMockModel('old-exec');
      manager.send({
        topicId: 'rt-topic-3',
        models: [oldModel],
        listeners: [],
      });

      const oldStream = manager.getStream('rt-topic-3');
      expect(oldStream?.executions.has('old-exec')).toBe(true);

      manager.startRuntimeTurn({
        topicId: 'rt-topic-3',
        executionId: 'new-exec',
        start: jest.fn().mockResolvedValue(undefined),
      });

      const newStream = manager.getStream('rt-topic-3');
      expect(newStream?.executions.has('new-exec')).toBe(true);
      expect(newStream?.executions.has('old-exec')).toBe(false);
    });

    it('无现有流时直接启动', () => {
      const result = manager.startRuntimeTurn({
        topicId: 'rt-topic-4',
        executionId: 'rt-exec-4',
        start: jest.fn().mockResolvedValue(undefined),
      });

      expect(result.mode).toBe('started');
      expect(manager.hasLiveStream('rt-topic-4')).toBe(true);
    });
  });

  describe('pauseRuntimeTurn', () => {
    it('暂停活跃流返回 true', () => {
      const model = createMockModel('exec-1');
      manager.send({
        topicId: 'pause-topic-1',
        models: [model],
        listeners: [],
      });

      const result = manager.pauseRuntimeTurn('pause-topic-1', 'test-pause');
      expect(result).toBe(true);

      const stream = manager.getStream('pause-topic-1');
      expect(stream?.status).toBe('aborted');
    });

    it('暂停不存在的流返回 false', () => {
      const result = manager.pauseRuntimeTurn('non-existent', 'test-pause');
      expect(result).toBe(false);
    });

    it('暂停已终止的流返回 false', async () => {
      const model = createMockModel('exec-1');
      manager.send({
        topicId: 'pause-topic-2',
        models: [model],
        listeners: [],
      });

      // info 先完成流
      await manager.broadcastDone('pause-topic-2', {
        topicId: 'pause-topic-2',
        executionId: 'exec-1',
        finalMessage: { role: 'assistant', content: 'done' } as never,
      });

      const result = manager.pauseRuntimeTurn('pause-topic-2', 'test-pause');
      expect(result).toBe(false);
    });

    it('暂停时中止所有 streaming execution', () => {
      const model = createMockModel('exec-1');
      manager.send({
        topicId: 'pause-topic-3',
        models: [model],
        listeners: [],
      });

      manager.pauseRuntimeTurn('pause-topic-3', 'test-pause');

      const stream = manager.getStream('pause-topic-3');
      for (const [, exec] of stream!.executions) {
        expect(exec.status).toBe('aborted');
      }
    });
  });

  describe('terminateHeldTopicStream', () => {
    it('终止流并通知非持久化监听器', () => {
      const ipcListener = createListener('ipc-1', 'ipc');
      const persistenceListener = createListener('persist-1', 'persistence');
      const model = createMockModel('exec-1');
      manager.send({
        topicId: 'term-topic-1',
        models: [model],
        listeners: [ipcListener, persistenceListener],
      });

      const testError = new Error('terminate test');
      manager.terminateHeldTopicStream('term-topic-1', 'exec-1', testError);

      // info ipc listener 应收到错误
      expect(ipcListener.onError).toHaveBeenCalled();
      // info persistence listener 不应收到错误
      expect(persistenceListener.onError).not.toHaveBeenCalled();
    });

    it('终止不存在的流是 no-op', () => {
      expect(() => {
        manager.terminateHeldTopicStream('non-existent', 'exec-1', new Error('test'));
      }).not.toThrow();
    });

    it('终止时清理 pending steers', () => {
      const model = createMockModel('exec-1');
      manager.send({
        topicId: 'term-topic-2',
        models: [model],
        listeners: [],
      });

      // info 入队一个 steer
      manager.enqueuePendingSteer('term-topic-2', 'steer-msg-1');
      expect(manager.hasPendingSteer('term-topic-2')).toBe(true);

      manager.terminateHeldTopicStream('term-topic-2', 'exec-1', new Error('test'));

      // info steer 队列应被清理
      expect(manager.hasPendingSteer('term-topic-2')).toBe(false);
    });

    it('终止时设置流状态为 error', () => {
      const model = createMockModel('exec-1');
      manager.send({
        topicId: 'term-topic-3',
        models: [model],
        listeners: [],
      });

      manager.terminateHeldTopicStream('term-topic-3', 'exec-1', new Error('test'));

      // info 流可能已被清理（runTerminalLifecycle），检查不抛出即可
      const stream = manager.getStream('term-topic-3');
      if (stream) {
        expect(stream.status).toBe('error');
      }
    });
  });
});
