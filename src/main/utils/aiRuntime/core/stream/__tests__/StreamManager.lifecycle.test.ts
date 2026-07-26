/**
 * @jest-environment node
 */
// info P0-C: StreamLifecycle + streamPrompt 生命周期测试
// info 覆盖生命周期配置 / createStream 集成 / attach 检查 / streamPrompt / 清理策略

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
import {
  chatStreamLifecycle,
  promptStreamLifecycle,
  createChatStreamLifecycle,
} from '../lifecycle/StreamLifecycle';
import type { StreamListener, StreamDonePayload } from '../types';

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

describe('P0-C: StreamLifecycle 配置', () => {
  describe('chatStreamLifecycle', () => {
    it('配置正确 - 30s 宽限期 / 广播 / 不立即清除 / 支持 attach', () => {
      expect(chatStreamLifecycle.name).toBe('chat');
      expect(chatStreamLifecycle.gracePeriodMs).toBe(30_000);
      expect(chatStreamLifecycle.shouldBroadcast).toBe(true);
      expect(chatStreamLifecycle.shouldEvictImmediately).toBe(false);
      expect(chatStreamLifecycle.canAttach).toBe(true);
    });
  });

  describe('promptStreamLifecycle', () => {
    it('配置正确 - 0 宽限期 / 不广播 / 立即清除 / 不支持 attach', () => {
      expect(promptStreamLifecycle.name).toBe('prompt');
      expect(promptStreamLifecycle.gracePeriodMs).toBe(0);
      expect(promptStreamLifecycle.shouldBroadcast).toBe(false);
      expect(promptStreamLifecycle.shouldEvictImmediately).toBe(true);
      expect(promptStreamLifecycle.canAttach).toBe(false);
    });
  });

  describe('createChatStreamLifecycle', () => {
    it('支持自定义宽限期', () => {
      const custom = createChatStreamLifecycle(5_000);
      expect(custom.name).toBe('chat');
      expect(custom.gracePeriodMs).toBe(5_000);
      expect(custom.shouldBroadcast).toBe(true);
      expect(custom.shouldEvictImmediately).toBe(false);
      expect(custom.canAttach).toBe(true);
    });
  });
});

describe('P0-C: StreamManager.createStream 集成 lifecycle', () => {
  let manager: StreamManager;

  beforeEach(() => {
    jest.clearAllMocks();
    manager = new StreamManager({ backgroundMode: 'keep' });
  });

  it('默认使用 chatStreamLifecycle', () => {
    const stream = manager.createStream('topic-1');
    expect(stream.lifecycle).toBe(chatStreamLifecycle);
  });

  it('支持传入 promptStreamLifecycle', () => {
    const stream = manager.createStream('topic-1', promptStreamLifecycle);
    expect(stream.lifecycle).toBe(promptStreamLifecycle);
  });

  it('支持传入自定义 chat lifecycle', () => {
    const custom = createChatStreamLifecycle(5_000);
    const stream = manager.createStream('topic-1', custom);
    expect(stream.lifecycle).toBe(custom);
    expect(stream.lifecycle?.gracePeriodMs).toBe(5_000);
  });

  it('幂等 - 已存在时返回已有流（保留原 lifecycle）', () => {
    const stream1 = manager.createStream('topic-1', promptStreamLifecycle);
    const stream2 = manager.createStream('topic-1', chatStreamLifecycle);
    // info 第二次调用返回已有流，lifecycle 不变
    expect(stream2).toBe(stream1);
    expect(stream2.lifecycle).toBe(promptStreamLifecycle);
  });
});

describe('P0-C: attach 检查 canAttach', () => {
  let manager: StreamManager;

  beforeEach(() => {
    jest.clearAllMocks();
    manager = new StreamManager({ backgroundMode: 'keep' });
  });

  it('chat 流（canAttach=true）支持 attach', () => {
    manager.createStream('topic-1', chatStreamLifecycle);
    manager.createExecution('topic-1', 'exec-1');
    manager.updateStatus('topic-1', 'streaming');

    const listener = createListener('listener-1');
    const result = manager.attach('topic-1', listener);

    // info 活跃流 attach 成功
    expect(result.status).toBe('attached');
  });

  it('prompt 流（canAttach=false）attach 返回 not-found', () => {
    manager.createStream('topic-1', promptStreamLifecycle);
    manager.createExecution('topic-1', 'exec-1');
    manager.updateStatus('topic-1', 'streaming');

    const listener = createListener('listener-1');
    const result = manager.attach('topic-1', listener);

    // info prompt 流不支持 attach，返回 not-found
    expect(result.status).toBe('not-found');
  });
});

describe('P0-C: streamPrompt 方法', () => {
  let manager: StreamManager;

  beforeEach(() => {
    jest.clearAllMocks();
    manager = new StreamManager({ backgroundMode: 'keep' });
  });

  it('创建流并返回 started 模式', () => {
    const result = manager.streamPrompt({
      topicId: 'prompt-1',
      prompt: '翻译这段文本',
      modelId: 'gpt-4',
    });

    expect(result.mode).toBe('started');
    expect(result.executionIds).toEqual(['gpt-4']);
  });

  it('流使用 promptStreamLifecycle', () => {
    manager.streamPrompt({
      topicId: 'prompt-1',
      prompt: '翻译',
      modelId: 'gpt-4',
    });

    const stream = manager.getStream('prompt-1');
    expect(stream).toBeDefined();
    expect(stream?.lifecycle).toBe(promptStreamLifecycle);
  });

  it('流状态为 streaming', () => {
    manager.streamPrompt({
      topicId: 'prompt-1',
      prompt: '翻译',
      modelId: 'gpt-4',
    });

    const stream = manager.getStream('prompt-1');
    expect(stream?.status).toBe('streaming');
  });

  it('注册 listeners 到流', () => {
    const listener = createListener('listener-1');
    manager.streamPrompt({
      topicId: 'prompt-1',
      prompt: '翻译',
      modelId: 'gpt-4',
      listeners: [listener],
    });

    const stream = manager.getStream('prompt-1');
    expect(stream?.listeners.has('listener-1')).toBe(true);
  });

  it('关联外部 signal 到 abortController', () => {
    const external = new AbortController();
    manager.streamPrompt({
      topicId: 'prompt-1',
      prompt: '翻译',
      modelId: 'gpt-4',
      signal: external.signal,
    });

    const stream = manager.getStream('prompt-1');
    const execution = stream?.executions.get('gpt-4');

    // info 触发外部 signal
    external.abort('test-abort');
    expect(execution?.abortController.signal.aborted).toBe(true);
  });

  it('已 aborted 的 signal 同步传播', () => {
    const external = new AbortController();
    external.abort('pre-aborted');

    manager.streamPrompt({
      topicId: 'prompt-1',
      prompt: '翻译',
      modelId: 'gpt-4',
      signal: external.signal,
    });

    const stream = manager.getStream('prompt-1');
    const execution = stream?.executions.get('gpt-4');
    expect(execution?.abortController.signal.aborted).toBe(true);
  });

  it('caller 可通过 broadcastChunk 推送 chunk', () => {
    const listener = createListener('listener-1');
    manager.streamPrompt({
      topicId: 'prompt-1',
      prompt: '翻译',
      modelId: 'gpt-4',
      listeners: [listener],
    });

    // info caller 推送 chunk
    manager.broadcastChunk('prompt-1', 'gpt-4', {
      topicId: 'prompt-1',
      executionId: 'gpt-4',
      chunk: { type: 'text-delta', content: 'hello' },
    });

    // info listener 收到 chunk
    expect(listener.onChunk).toHaveBeenCalled();
  });
});

describe('P0-C: streamPrompt 完成后立即清除', () => {
  let manager: StreamManager;

  beforeEach(() => {
    jest.clearAllMocks();
    manager = new StreamManager({ backgroundMode: 'keep' });
  });

  it('broadcastDone 后立即清除 prompt 流', async () => {
    manager.streamPrompt({
      topicId: 'prompt-1',
      prompt: '翻译',
      modelId: 'gpt-4',
    });

    // info 流存在
    expect(manager.getStream('prompt-1')).toBeDefined();

    // info 推送完成事件
    const payload: StreamDonePayload = {
      topicId: 'prompt-1',
      executionId: 'gpt-4',
      finalMessage: { role: 'assistant', content: 'translated' },
    };
    await manager.broadcastDone('prompt-1', payload);

    // info prompt 流应立即清除（shouldEvictImmediately=true）
    expect(manager.getStream('prompt-1')).toBeUndefined();
  });

  it('broadcastError 后立即清除 prompt 流', async () => {
    manager.streamPrompt({
      topicId: 'prompt-1',
      prompt: '翻译',
      modelId: 'gpt-4',
    });

    await manager.broadcastError('prompt-1', {
      topicId: 'prompt-1',
      executionId: 'gpt-4',
      error: new Error('translate failed'),
    });

    expect(manager.getStream('prompt-1')).toBeUndefined();
  });

  it('broadcastPaused 后立即清除 prompt 流', async () => {
    manager.streamPrompt({
      topicId: 'prompt-1',
      prompt: '翻译',
      modelId: 'gpt-4',
    });

    await manager.broadcastPaused('prompt-1', {
      topicId: 'prompt-1',
      executionId: 'gpt-4',
      finalMessage: { role: 'assistant', content: '' },
    });

    expect(manager.getStream('prompt-1')).toBeUndefined();
  });
});

describe('P0-C: chat 流宽限期清理', () => {
  let manager: StreamManager;

  beforeEach(() => {
    jest.clearAllMocks();
    // info 使用 0 宽限期配置以避免测试等待
    manager = new StreamManager({ backgroundMode: 'keep', gracePeriodMs: 0 });
  });

  it('chat 流 broadcastDone 后不立即清除（在宽限期内保留）', async () => {
    manager.createStream('topic-1', chatStreamLifecycle);
    manager.createExecution('topic-1', 'exec-1');
    manager.updateStatus('topic-1', 'streaming');

    await manager.broadcastDone('topic-1', {
      topicId: 'topic-1',
      executionId: 'exec-1',
      finalMessage: { role: 'assistant', content: 'done' },
    });

    // info chat 流不立即清除
    expect(manager.getStream('topic-1')).toBeDefined();
  });
});
