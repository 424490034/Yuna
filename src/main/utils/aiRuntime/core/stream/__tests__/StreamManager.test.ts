/**
 * @jest-environment node
 */
// info StreamManager 统一路由架构扩展部分测试
// info 测试 hasLiveStream / send / dispatch（含并发锁）

// info mock logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { StreamManager } from '../StreamManager';
import type { StreamListener } from '../types';
import type { PreparedModel } from '../context/ChatContextProvider';

// info 创建 mock listener
const createListener = (id: string): StreamListener => ({
  id,
  kind: 'ipc',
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

describe('StreamManager 统一路由架构扩展', () => {
  let manager: StreamManager;

  beforeEach(() => {
    jest.clearAllMocks();
    manager = new StreamManager({ backgroundMode: 'keep' });
  });

  describe('hasLiveStream', () => {
    it('不存在的 topic 返回 false', () => {
      expect(manager.hasLiveStream('non-existent')).toBe(false);
    });

    it('pending 状态返回 false（listener 注册创建的未启动流不算活跃，避免首轮误入 steer）', () => {
      manager.createStream('test-topic');
      manager.updateStatus('test-topic', 'pending');
      expect(manager.hasLiveStream('test-topic')).toBe(false);
    });

    it('streaming 状态返回 true', () => {
      manager.createStream('test-topic');
      manager.updateStatus('test-topic', 'streaming');
      expect(manager.hasLiveStream('test-topic')).toBe(true);
    });

    it('awaiting-approval 状态返回 true', () => {
      manager.createStream('test-topic');
      manager.updateStatus('test-topic', 'awaiting-approval');
      expect(manager.hasLiveStream('test-topic')).toBe(true);
    });

    it('done 状态返回 false', () => {
      manager.createStream('test-topic');
      manager.updateStatus('test-topic', 'done');
      expect(manager.hasLiveStream('test-topic')).toBe(false);
    });

    it('aborted 状态返回 false', () => {
      manager.createStream('test-topic');
      manager.updateStatus('test-topic', 'aborted');
      expect(manager.hasLiveStream('test-topic')).toBe(false);
    });

    it('error 状态返回 false', () => {
      manager.createStream('test-topic');
      manager.updateStatus('test-topic', 'error');
      expect(manager.hasLiveStream('test-topic')).toBe(false);
    });
  });

  describe('send', () => {
    it('注册 listeners 到 stream', () => {
      const listener = createListener('listener-1');
      const model = createMockModel('exec-1');

      manager.send({
        topicId: 'test-topic',
        models: [model],
        listeners: [listener],
      });

      // info listener 应已注册（通过 addListener 后可在 stream 中找到）
      const stream = manager.getStream('test-topic');
      expect(stream).toBeDefined();
      expect(stream?.listeners.has('listener-1')).toBe(true);
    });

    it('空 models 数组返回 enqueued 模式', () => {
      const result = manager.send({
        topicId: 'test-topic',
        models: [],
      });

      expect(result.mode).toBe('enqueued');
      expect(result.executionIds).toHaveLength(0);
    });

    it('单个 model 返回 started 模式和正确的 executionId', () => {
      const model = createMockModel('exec-1');

      const result = manager.send({
        topicId: 'test-topic',
        models: [model],
      });

      expect(result.mode).toBe('started');
      expect(result.executionIds).toEqual(['exec-1']);
    });

    it('多个 models 返回所有 executionIds', () => {
      const model1 = createMockModel('exec-1');
      const model2 = createMockModel('exec-2');

      const result = manager.send({
        topicId: 'test-topic',
        models: [model1, model2],
      });

      expect(result.mode).toBe('started');
      expect(result.executionIds).toEqual(['exec-1', 'exec-2']);
    });

    it('调用 model.start 启动执行单元', () => {
      const model = createMockModel('exec-1');

      manager.send({
        topicId: 'test-topic',
        models: [model],
      });

      expect(model.start).toHaveBeenCalled();
    });

    it('model.start 异常时不抛出错误（内部捕获）', () => {
      const model: PreparedModel = {
        modelId: 'test-model',
        executionId: 'exec-1',
        start: jest.fn().mockRejectedValue(new Error('start failed')),
      };

      expect(() => {
        manager.send({
          topicId: 'test-topic',
          models: [model],
        });
      }).not.toThrow();
    });

    it('model.abortController 关联到 execution', () => {
      const abortController = new AbortController();
      const model: PreparedModel = {
        modelId: 'test-model',
        executionId: 'exec-1',
        start: jest.fn().mockResolvedValue(undefined),
        abortController,
      };

      manager.send({
        topicId: 'test-topic',
        models: [model],
      });

      // info 触发 model 的 abort
      abortController.abort('test-abort');

      // info execution 的 abort 也应被触发
      const stream = manager.getStream('test-topic');
      const execution = stream?.executions.get('exec-1');
      expect(execution?.abortController.signal.aborted).toBe(true);
    });

    it('send 后流状态为 streaming', () => {
      const model = createMockModel('exec-1');

      manager.send({
        topicId: 'test-topic',
        models: [model],
      });

      const stream = manager.getStream('test-topic');
      expect(stream?.status).toBe('streaming');
    });
  });

  describe('activeCount', () => {
    it('初始为 0', () => {
      expect(manager.activeCount).toBe(0);
    });

    it('创建流后增加', () => {
      manager.createStream('topic-1');
      expect(manager.activeCount).toBe(1);

      manager.createStream('topic-2');
      expect(manager.activeCount).toBe(2);
    });
  });

  describe('dispatch', () => {
    it('调用 dispatchStreamRequest 并返回结果', async () => {
      // info 使用真实的 StreamManager 和 mock 的 Provider
      // info dispatch 内部动态 import dispatch.ts，会加载真实的 Provider
      // info 我们通过 mock topic 模块来控制 canHandle

      // info mock AgentChatContextProvider 和 EdgeChatContextProvider
      jest.mock('../context/AgentChatContextProvider', () => ({
        agentChatContextProvider: {
          name: 'agent-session',
          canHandle: jest.fn(() => false),
          prepareDispatch: jest.fn(),
        },
      }));

      jest.mock('../context/EdgeChatContextProvider', () => ({
        edgeChatContextProvider: {
          name: 'edge',
          canHandle: jest.fn(() => true),
          prepareDispatch: jest.fn().mockResolvedValue({
            topicId: 'edge-topic',
            models: [createMockModel('default')],
            listeners: [],
            isMultiModel: false,
          }),
        },
      }));

      const subscriber = createListener('sub-1');
      const result = await manager.dispatch(subscriber, {
        topicId: 'edge-topic',
        trigger: 'submit-message',
        userMessage: 'hello',
      });

      // info 成功分支返回 UnifiedStreamResponse（无 success 字段）
      expect(result).toEqual(
        expect.objectContaining({
          topicId: 'edge-topic',
          mode: 'started',
          executionIds: ['default'],
        }),
      );
    });

    it('dispatch 通过 withDispatchLock 串行化调度', async () => {
      // info spy withDispatchLock 验证 dispatch 加锁防止并发竞态
      const spy = jest.spyOn(manager, 'withDispatchLock');

      const subscriber = createListener('sub-2');
      await manager.dispatch(subscriber, {
        topicId: 'edge-topic',
        trigger: 'submit-message',
        userMessage: 'hello',
      });

      // info 应以 topicId 为 key 调用 withDispatchLock
      expect(spy).toHaveBeenCalledWith('edge-topic', expect.any(Function));
      spy.mockRestore();
    });
  });
});
