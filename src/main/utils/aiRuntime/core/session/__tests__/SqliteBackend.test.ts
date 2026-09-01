/**
 * @jest-environment node
 */
// info SqliteBackend + PersistentMessagePart 扩展类型测试
// info 测试 schemaVersion 字段、parts 全类型序列化/反序列化、旧格式兼容

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { MemoryBackend } from '../MemoryBackend';
import type { PersistentMessagePart } from '../types';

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

// info AC-01: PersistentMessagePart 支持全部 8+ 种 part 类型
describe('PersistentMessagePart 扩展类型', () => {
  // info 测试用例: text part 可存取
  it('text part 可存取', async () => {
    const { backend, topicId } = await setupBackend();
    const textPart: PersistentMessagePart = {
      type: 'text',
      text: 'Hello World',
    };
    const msg = await backend.createMessage({
      topicId,
      role: 'assistant',
      content: 'Hello World',
      status: 'complete',
      parts: [textPart],
    });
    const retrieved = await backend.getMessage(msg.id);
    expect(retrieved?.parts).toHaveLength(1);
    expect(retrieved?.parts?.[0]).toEqual(textPart);
  });

  // info 测试用例: reasoning part 可存取
  it('reasoning part 可存取', async () => {
    const { backend, topicId } = await setupBackend();
    const reasoningPart: PersistentMessagePart = {
      type: 'reasoning',
      text: 'Let me think about this...',
    };
    const msg = await backend.createMessage({
      topicId,
      role: 'assistant',
      content: 'Answer',
      status: 'complete',
      parts: [reasoningPart],
    });
    const retrieved = await backend.getMessage(msg.id);
    expect(retrieved?.parts?.[0]).toEqual(reasoningPart);
  });

  // info 测试用例: tool-call part 可存取
  it('tool-call part 可存取', async () => {
    const { backend, topicId } = await setupBackend();
    const toolCallPart: PersistentMessagePart = {
      type: 'tool-call',
      toolCallId: 'tc-1',
      toolName: 'search',
      args: { query: 'test' },
    };
    const msg = await backend.createMessage({
      topicId,
      role: 'assistant',
      content: '',
      status: 'complete',
      parts: [toolCallPart],
    });
    const retrieved = await backend.getMessage(msg.id);
    expect(retrieved?.parts?.[0]).toEqual(toolCallPart);
  });

  // info 测试用例: tool-result part 可存取
  it('tool-result part 可存取', async () => {
    const { backend, topicId } = await setupBackend();
    const toolResultPart: PersistentMessagePart = {
      type: 'tool-result',
      toolCallId: 'tc-1',
      toolName: 'search',
      result: 'result text',
    };
    const msg = await backend.createMessage({
      topicId,
      role: 'tool',
      content: '',
      status: 'complete',
      parts: [toolResultPart],
    });
    const retrieved = await backend.getMessage(msg.id);
    expect(retrieved?.parts?.[0]).toEqual(toolResultPart);
  });

  // info 测试用例: error part 可存取
  it('error part 可存取', async () => {
    const { backend, topicId } = await setupBackend();
    const errorPart: PersistentMessagePart = {
      type: 'error',
      message: 'Something went wrong',
      code: 'ERR_500',
    };
    const msg = await backend.createMessage({
      topicId,
      role: 'assistant',
      content: '',
      status: 'error',
      parts: [errorPart],
    });
    const retrieved = await backend.getMessage(msg.id);
    expect(retrieved?.parts?.[0]).toEqual(errorPart);
  });

  // info 测试用例: file part 可存取（向后兼容）
  it('file part 可存取', async () => {
    const { backend, topicId } = await setupBackend();
    const filePart: PersistentMessagePart = {
      type: 'file',
      url: 'file:///tmp/test.png',
      mimeType: 'image/png',
      fileName: 'test.png',
    };
    const msg = await backend.createMessage({
      topicId,
      role: 'user',
      content: '',
      status: 'complete',
      parts: [filePart],
    });
    const retrieved = await backend.getMessage(msg.id);
    expect(retrieved?.parts?.[0]).toEqual(filePart);
  });

  // info 测试用例: citation part 可存取
  it('citation part 可存取', async () => {
    const { backend, topicId } = await setupBackend();
    const citationPart: PersistentMessagePart = {
      type: 'citation',
      title: 'Reference',
      url: 'https://example.com',
    };
    const msg = await backend.createMessage({
      topicId,
      role: 'assistant',
      content: '',
      status: 'complete',
      parts: [citationPart],
    });
    const retrieved = await backend.getMessage(msg.id);
    expect(retrieved?.parts?.[0]).toEqual(citationPart);
  });

  // info 测试用例: 多种 part 混合存储
  it('多种 part 混合存储可正确往返', async () => {
    const { backend, topicId } = await setupBackend();
    const parts: PersistentMessagePart[] = [
      { type: 'reasoning', text: 'Thinking...' },
      { type: 'text', text: 'Answer' },
      { type: 'tool-call', toolCallId: 'tc-1', toolName: 'calc', args: { x: 1 } },
      { type: 'tool-result', toolCallId: 'tc-1', toolName: 'calc', result: '42' },
    ];
    const msg = await backend.createMessage({
      topicId,
      role: 'assistant',
      content: 'Answer',
      status: 'complete',
      parts,
    });
    const retrieved = await backend.getMessage(msg.id);
    expect(retrieved?.parts).toHaveLength(4);
    expect(retrieved?.parts?.[0].type).toBe('reasoning');
    expect(retrieved?.parts?.[1].type).toBe('text');
    expect(retrieved?.parts?.[2].type).toBe('tool-call');
    expect(retrieved?.parts?.[3].type).toBe('tool-result');
  });

  // info 测试用例: data-translation part 可存取
  it('data-translation part 可存取', async () => {
    const { backend, topicId } = await setupBackend();
    const dtPart: PersistentMessagePart = {
      type: 'data-translation',
      sourceText: 'Hello',
      translatedText: '你好',
      targetLanguage: 'zh',
      sourceLanguage: 'en',
    };
    const msg = await backend.createMessage({
      topicId,
      role: 'assistant',
      content: '你好',
      status: 'complete',
      parts: [dtPart],
    });
    const retrieved = await backend.getMessage(msg.id);
    expect(retrieved?.parts?.[0]).toEqual(dtPart);
  });
});

// info AC-02: 旧格式消息（无 parts）兼容
describe('旧格式消息兼容', () => {
  // info 测试用例: 无 parts 的消息返回 undefined
  it('无 parts 的消息应返回 undefined parts', async () => {
    const { backend, topicId } = await setupBackend();
    const msg = await backend.createMessage({
      topicId,
      role: 'user',
      content: 'Hello',
      status: 'complete',
    });
    const retrieved = await backend.getMessage(msg.id);
    expect(retrieved?.parts).toBeUndefined();
  });
});

// info AC-03: schemaVersion 字段
describe('schemaVersion 字段', () => {
  // info 测试用例: PersistentMessage 可携带 schemaVersion
  it('PersistentMessage 可携带 schemaVersion', async () => {
    const { backend, topicId } = await setupBackend();
    const msg = await backend.createMessage({
      topicId,
      role: 'user',
      content: 'Hello',
      status: 'complete',
      schemaVersion: 2,
    });
    const retrieved = await backend.getMessage(msg.id);
    expect(retrieved?.schemaVersion).toBe(2);
  });

  // info 测试用例: 未指定 schemaVersion 时为 undefined
  it('未指定 schemaVersion 时为 undefined', async () => {
    const { backend, topicId } = await setupBackend();
    const msg = await backend.createMessage({
      topicId,
      role: 'user',
      content: 'Hello',
      status: 'complete',
    });
    const retrieved = await backend.getMessage(msg.id);
    expect(retrieved?.schemaVersion).toBeUndefined();
  });
});

// info B1: clientMessageId — 渲染端指定 ID 持久化（统一渲染端/DB 两套 ID 体系）
describe('clientMessageId 指定 ID 持久化', () => {
  // info 测试用例: 传入显式 id 时按该 ID 创建并可查回
  it('传入显式 id 时按该 ID 创建', async () => {
    const { backend, topicId } = await setupBackend();
    const msg = await backend.createMessage({
      id: 'msg-1-1788246867806',
      topicId,
      role: 'user',
      content: 'Hello',
      status: 'complete',
    });
    expect(msg.id).toBe('msg-1-1788246867806');
    const retrieved = await backend.getMessage('msg-1-1788246867806');
    expect(retrieved?.content).toBe('Hello');
  });

  // info 测试用例: 显式 id 冲突时回退生成 ID，不中断写入
  it('显式 id 冲突时回退生成 ID', async () => {
    const { backend, topicId } = await setupBackend();
    const first = await backend.createMessage({
      id: 'msg-dup-1',
      topicId,
      role: 'user',
      content: 'first',
      status: 'complete',
    });
    const second = await backend.createMessage({
      id: 'msg-dup-1',
      topicId,
      role: 'user',
      content: 'second',
      status: 'complete',
    });
    // info 第二条回退为新 ID，且与首条不同
    expect(second.id).not.toBe('msg-dup-1');
    expect(second.id).not.toBe(first.id);
    // info 首条内容未被覆盖
    const firstRetrieved = await backend.getMessage('msg-dup-1');
    expect(firstRetrieved?.content).toBe('first');
  });

  // info 测试用例: 未传 id 时保持自动生成行为
  it('未传 id 时自动生成', async () => {
    const { backend, topicId } = await setupBackend();
    const msg = await backend.createMessage({
      topicId,
      role: 'user',
      content: 'Hello',
      status: 'complete',
    });
    // info 自动生成 ID 形如 <ts>-<random>
    expect(msg.id).toMatch(/^\d+-[a-z0-9]+$/);
  });
});
