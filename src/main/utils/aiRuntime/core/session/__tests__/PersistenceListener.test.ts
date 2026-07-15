/**
 * @jest-environment node
 */
// info PersistenceListener 单元测试
// info 测试 createPlaceholder / onChunk / onDone / onPaused / onError / isAlive / dispose

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { PersistenceListener } from '../PersistenceListener';
import { MemoryBackend } from '../MemoryBackend';
import type { StreamChunkPayload, StreamDonePayload, StreamErrorPayload } from '../../stream/types';

// info 辅助：创建 MemoryBackend 实例 + Topic
async function setupBackend(): Promise<{ backend: MemoryBackend; topicId: string }> {
  const backend = new MemoryBackend();
  const topic = await backend.createTopic({
    assistantId: 'default',
    featureType: 'edge',
    title: 'Test',
    status: 'active',
    permissions: { canView: true, canEdit: true, canDelete: true, canExport: false },
    orderKey: String(Date.now()),
  });
  return { backend, topicId: topic.id };
}

// info 辅助：构造 StreamChunkPayload
function makeChunk(content: string, topicId: string = 't-1'): StreamChunkPayload {
  return {
    topicId,
    executionId: 'exec-1',
    chunk: { type: 'text-delta', content },
  };
}

// info 辅助：构造 StreamDonePayload
function makeDone(content: string, topicId: string = 't-1'): StreamDonePayload {
  return {
    topicId,
    executionId: 'exec-1',
    finalMessage: {
      role: 'assistant',
      content,
    },
  };
}

// info 辅助：构造 StreamErrorPayload
function makeError(message: string, topicId: string = 't-1'): StreamErrorPayload {
  return {
    topicId,
    executionId: 'exec-1',
    error: new Error(message),
  };
}

// info AC-01: createPlaceholder 创建 pending 消息
describe('PersistenceListener createPlaceholder', () => {
  // info 测试用例 1: createPlaceholder 创建 pending 消息并返回 ID
  it('createPlaceholder 应创建 pending 消息', async () => {
    const { backend, topicId } = await setupBackend();
    const listener = new PersistenceListener(backend);

    const msgId = await listener.createPlaceholder(topicId);

    expect(msgId).toBeDefined();
    expect(typeof msgId).toBe('string');
    expect(listener.getMessageId()).toBe(msgId);

    // info 验证消息已写入 backend
    const msg = await backend.getMessage(msgId);
    expect(msg).not.toBeNull();
    expect(msg?.status).toBe('pending');
    expect(msg?.topicId).toBe(topicId);
  });

  // info 测试用例 2: createPlaceholder 可接收 parentId
  it('createPlaceholder 可接收 parentId', async () => {
    const { backend, topicId } = await setupBackend();
    const listener = new PersistenceListener(backend);

    const msgId = await listener.createPlaceholder(topicId, 'parent-msg-1');
    const msg = await backend.getMessage(msgId);

    expect(msg?.parentId).toBe('parent-msg-1');
  });
});

// info AC-02: onChunk 累积文本内容
describe('PersistenceListener onChunk', () => {
  // info 测试用例 3: onChunk 累积 text-delta 内容
  it('onChunk 应累积 text-delta 内容', () => {
    const backend = new MemoryBackend();
    const listener = new PersistenceListener(backend);

    listener.onChunk(makeChunk('Hello '));
    listener.onChunk(makeChunk('World'));
    listener.onChunk(makeChunk('!'));

    expect(listener.getAccumulatedContent()).toBe('Hello World!');
  });

  // info 测试用例 4: onChunk 忽略非 text-delta 类型
  it('onChunk 应忽略非 text-delta 类型', () => {
    const backend = new MemoryBackend();
    const listener = new PersistenceListener(backend);

    listener.onChunk({
      topicId: 't-1',
      executionId: 'exec-1',
      chunk: { type: 'think', content: 'thinking...' },
    });

    expect(listener.getAccumulatedContent()).toBe('');
  });
});

// info AC-03: onDone 标记消息完成
describe('PersistenceListener onDone', () => {
  // info 测试用例 5: onDone 将消息标记为 complete
  it('onDone 应将消息标记为 complete', async () => {
    const { backend, topicId } = await setupBackend();
    const listener = new PersistenceListener(backend);

    const msgId = await listener.createPlaceholder(topicId);
    listener.onChunk(makeChunk('Hello World', topicId));
    await listener.onDone(makeDone('Final content', topicId));

    const msg = await backend.getMessage(msgId);
    expect(msg?.status).toBe('complete');
    expect(msg?.content).toBe('Hello World');
    expect(msg?.completedAt).toBeGreaterThan(0);
  });

  // info 测试用例 6: onDone 无 messageId 时无害
  it('onDone 无 messageId 时应无害', async () => {
    const backend = new MemoryBackend();
    const listener = new PersistenceListener(backend);

    await expect(
      listener.onDone(makeDone('test')),
    ).resolves.toBeUndefined();
  });

  // info 测试用例 7: onDone 无累积内容时使用 finalMessage
  it('onDone 无累积内容时应使用 finalMessage.content', async () => {
    const { backend, topicId } = await setupBackend();
    const listener = new PersistenceListener(backend);

    const msgId = await listener.createPlaceholder(topicId);
    await listener.onDone(makeDone('Final message', topicId));

    const msg = await backend.getMessage(msgId);
    expect(msg?.content).toBe('Final message');
  });
});

// info AC-04: onPaused 标记消息中止
describe('PersistenceListener onPaused', () => {
  // info 测试用例 8: onPaused 将消息标记为 aborted
  it('onPaused 应将消息标记为 aborted', async () => {
    const { backend, topicId } = await setupBackend();
    const listener = new PersistenceListener(backend);

    const msgId = await listener.createPlaceholder(topicId);
    listener.onChunk(makeChunk('Partial...', topicId));
    await listener.onPaused(makeDone('Partial...', topicId));

    const msg = await backend.getMessage(msgId);
    expect(msg?.status).toBe('aborted');
    expect(msg?.content).toBe('Partial...');
  });
});

// info AC-05: onError 标记消息错误
describe('PersistenceListener onError', () => {
  // info 测试用例 9: onError 将消息标记为 error
  it('onError 应将消息标记为 error', async () => {
    const { backend, topicId } = await setupBackend();
    const listener = new PersistenceListener(backend);

    const msgId = await listener.createPlaceholder(topicId);
    listener.onChunk(makeChunk('Before error...', topicId));
    await listener.onError(makeError('Network timeout', topicId));

    const msg = await backend.getMessage(msgId);
    expect(msg?.status).toBe('error');
    expect(msg?.content).toBe('Before error...');
  });
});

// info AC-06: isAlive / dispose 生命周期
describe('PersistenceListener 生命周期', () => {
  // info 测试用例 10: 创建时 isAlive 为 true
  it('创建时 isAlive 应为 true', () => {
    const backend = new MemoryBackend();
    const listener = new PersistenceListener(backend);

    expect(listener.isAlive()).toBe(true);
  });

  // info 测试用例 11: dispose 后 isAlive 为 false
  it('dispose 后 isAlive 应为 false', () => {
    const backend = new MemoryBackend();
    const listener = new PersistenceListener(backend);

    listener.dispose();

    expect(listener.isAlive()).toBe(false);
  });
});

// info AC-07: 结构化 parts 捕获与持久化
describe('PersistenceListener 结构化 parts 捕获', () => {
  // info 辅助：构造 think chunk
  function makeThinkChunk(content: string, topicId: string = 't-1'): StreamChunkPayload {
    return {
      topicId,
      executionId: 'exec-1',
      chunk: { type: 'think', content },
    };
  }

  // info 辅助：构造 tool-call chunk
  function makeToolCallChunk(
    toolName: string,
    args: Record<string, unknown>,
    topicId: string = 't-1',
  ): StreamChunkPayload {
    return {
      topicId,
      executionId: 'exec-1',
      chunk: { type: 'tool-call', toolName, args },
    };
  }

  // info 辅助：构造 tool-result chunk
  function makeToolResultChunk(
    toolName: string,
    result: unknown,
    topicId: string = 't-1',
  ): StreamChunkPayload {
    return {
      topicId,
      executionId: 'exec-1',
      chunk: { type: 'tool-result', toolName, result },
    };
  }

  // info 测试用例: think chunk 被捕获为 reasoning part
  it('think chunk 应被捕获为 reasoning part', async () => {
    const { backend, topicId } = await setupBackend();
    const listener = new PersistenceListener(backend);

    const msgId = await listener.createPlaceholder(topicId);
    listener.onChunk(makeThinkChunk('Let me think...', topicId));
    listener.onChunk(makeChunk('Answer', topicId));
    await listener.onDone(makeDone('Answer', topicId));

    const msg = await backend.getMessage(msgId);
    expect(msg?.parts).toBeDefined();
    expect(msg?.parts?.length).toBeGreaterThanOrEqual(2);
    // info 第一个 part 应为 reasoning
    const reasoningPart = msg?.parts?.find((p) => p.type === 'reasoning');
    expect(reasoningPart).toBeDefined();
    expect(reasoningPart?.type === 'reasoning' && reasoningPart.text).toBe('Let me think...');
  });

  // info 测试用例: tool-call chunk 被捕获为 tool-call part
  it('tool-call chunk 应被捕获为 tool-call part', async () => {
    const { backend, topicId } = await setupBackend();
    const listener = new PersistenceListener(backend);

    const msgId = await listener.createPlaceholder(topicId);
    listener.onChunk(makeToolCallChunk('search', { query: 'test' }, topicId));
    listener.onChunk(makeChunk('Result', topicId));
    await listener.onDone(makeDone('Result', topicId));

    const msg = await backend.getMessage(msgId);
    const toolCallPart = msg?.parts?.find((p) => p.type === 'tool-call');
    expect(toolCallPart).toBeDefined();
    expect(toolCallPart?.type === 'tool-call' && toolCallPart.toolName).toBe('search');
  });

  // info 测试用例: tool-result chunk 被捕获为 tool-result part
  it('tool-result chunk 应被捕获为 tool-result part', async () => {
    const { backend, topicId } = await setupBackend();
    const listener = new PersistenceListener(backend);

    const msgId = await listener.createPlaceholder(topicId);
    listener.onChunk(makeToolResultChunk('search', 'found it', topicId));
    listener.onChunk(makeChunk('Done', topicId));
    await listener.onDone(makeDone('Done', topicId));

    const msg = await backend.getMessage(msgId);
    const toolResultPart = msg?.parts?.find((p) => p.type === 'tool-result');
    expect(toolResultPart).toBeDefined();
    expect(toolResultPart?.type === 'tool-result' && toolResultPart.toolName).toBe('search');
  });

  // info 测试用例: onDone 将完整 parts 写入 backend
  it('onDone 应将完整 parts 写入 backend', async () => {
    const { backend, topicId } = await setupBackend();
    const listener = new PersistenceListener(backend);

    const msgId = await listener.createPlaceholder(topicId);
    // info 模拟一个完整的流：thinking → text → tool-call → tool-result → text
    listener.onChunk(makeThinkChunk('Thinking...', topicId));
    listener.onChunk(makeChunk('Let me search.', topicId));
    listener.onChunk(makeToolCallChunk('search', { q: 'test' }, topicId));
    listener.onChunk(makeToolResultChunk('search', 'result data', topicId));
    listener.onChunk(makeChunk('Based on the search...', topicId));
    await listener.onDone(makeDone('Based on the search...', topicId));

    const msg = await backend.getMessage(msgId);
    expect(msg?.parts).toBeDefined();
    // info 4 parts: reasoning + text(accumulated) + tool-call + tool-result
    expect(msg?.parts?.length).toBeGreaterThanOrEqual(4);
    // info 验证 part 类型顺序
    const types = msg?.parts?.map((p) => p.type);
    expect(types).toContain('reasoning');
    expect(types).toContain('text');
    expect(types).toContain('tool-call');
    expect(types).toContain('tool-result');
  });

  // info 测试用例: onPaused 将已累积的 parts 写入 backend
  it('onPaused 应将已累积的 parts 写入 backend', async () => {
    const { backend, topicId } = await setupBackend();
    const listener = new PersistenceListener(backend);

    const msgId = await listener.createPlaceholder(topicId);
    listener.onChunk(makeThinkChunk('Partial thinking...', topicId));
    listener.onChunk(makeChunk('Partial...', topicId));
    await listener.onPaused(makeDone('Partial...', topicId));

    const msg = await backend.getMessage(msgId);
    expect(msg?.parts).toBeDefined();
    expect(msg?.parts?.length).toBeGreaterThanOrEqual(2);
    expect(msg?.parts?.some((p) => p.type === 'reasoning')).toBe(true);
  });
});
