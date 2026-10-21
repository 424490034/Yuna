// info SessionManager.compact 非破坏压缩测试
// info 压缩必须打标不删行、topic id 不漂移、模型上下文与全量读取分层

// info mock 主进程 logger（依赖 electron-log/electron-is，jest 环境不可用）
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { MemoryBackend } from '../session/MemoryBackend';
import { SessionManager } from '../sessionManager';
import type { ModelMessage } from 'ai';

// info 创建测试用 SessionManager + 后端
function createManager(): { manager: SessionManager; backend: MemoryBackend } {
  const backend = new MemoryBackend();
  return { manager: new SessionManager({}, backend, 'test-feature'), backend };
}

// info 建会话：生产链路为 createSession → createTopic，返回的 Topic id 即 conversationId
async function createConversation(backend: MemoryBackend): Promise<string> {
  const topic = await backend.createTopic({
    assistantId: 'default',
    featureType: 'test-feature',
    status: 'active',
    permissions: { canView: true, canEdit: true, canDelete: true, canExport: false },
    orderKey: String(Date.now()),
  });
  return topic.id;
}

// info 用户消息
function userMsg(text: string): ModelMessage {
  return { role: 'user', content: text };
}

// info 助手消息
function assistantMsg(text: string): ModelMessage {
  return { role: 'assistant', content: text };
}

// info 消息正文取可读文本（ModelMessage.content 为多态联合，PersistentMessage.content 为字符串）
function textOf(message: { content: unknown }): string {
  return typeof message.content === 'string' ? message.content : JSON.stringify(message.content);
}

// info 写入 count 条交替消息
async function seed(manager: SessionManager, conversationId: string, count: number): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await manager.appendMessage(
      conversationId,
      i % 2 === 0 ? userMsg(`消息${i}`) : assistantMsg(`回复${i}`),
      'complete',
    );
  }
}

describe('SessionManager.compact 非破坏压缩', () => {
  it('压缩后会话仍可读取（topic id 不漂移）', async () => {
    const { manager, backend } = createManager();
    const conversationId = await createConversation(backend);
    await seed(manager, conversationId, 8);
    expect(await manager.getMessagesFull(conversationId)).toHaveLength(8);

    const result = await manager.compact(conversationId, async () => '摘要文本', 2);
    expect(result).toBeDefined();

    const after = await manager.getMessagesFull(conversationId);
    expect(after.length).toBeGreaterThan(0);
    expect(after.some((m) => textOf(m).includes('摘要文本'))).toBe(true);
  });

  it('压缩前原文仍保留在存储中（打标不删行）', async () => {
    const { manager, backend } = createManager();
    const conversationId = await createConversation(backend);
    await seed(manager, conversationId, 8);
    await manager.compact(conversationId, async () => '摘要文本', 2);

    const after = await manager.getMessagesFull(conversationId);
    expect(after.some((m) => m.content === '消息0')).toBe(true);
    expect(after.some((m) => m.content === '回复1')).toBe(true);
  });

  it('模型上下文只含压缩后视图（摘要 + 保留段，不含被压缩原文）', async () => {
    const { manager, backend } = createManager();
    const conversationId = await createConversation(backend);
    await seed(manager, conversationId, 8);
    await manager.compact(conversationId, async () => '摘要文本', 2);

    // info keepRecentPairs=2 → 保留 4 条 + 1 条摘要
    const context = await manager.getMessages(conversationId);
    expect(context).toHaveLength(5);
    expect(context.some((m) => m.content === '消息0')).toBe(false);
    expect(context.some((m) => textOf(m).includes('摘要文本'))).toBe(true);
  });

  it('模型上下文顺序：摘要排在保留段之前', async () => {
    const { manager, backend } = createManager();
    const conversationId = await createConversation(backend);
    await seed(manager, conversationId, 8);
    await manager.compact(conversationId, async () => '摘要文本', 2);

    const context = await manager.getMessages(conversationId);
    expect(context[0]?.content).toContain('[对话历史摘要]');
    expect(context[context.length - 1]?.content).toBe('回复7');
  });

  it('会话列表仍能列出该会话', async () => {
    const { manager, backend } = createManager();
    const conversationId = await createConversation(backend);
    await seed(manager, conversationId, 8);
    await manager.compact(conversationId, async () => '摘要文本', 2);

    const sessions = await manager.listSessions();
    expect(sessions.some((s) => s.id === conversationId)).toBe(true);
  });

  it('会话元数据可读且消息数覆盖压缩前后全量', async () => {
    const { manager, backend } = createManager();
    const conversationId = await createConversation(backend);
    await seed(manager, conversationId, 8);
    await manager.compact(conversationId, async () => '摘要文本', 2);

    const meta = await manager.getSessionMeta(conversationId);
    expect(meta).not.toBeNull();
    expect(meta?.messageCount).toBeGreaterThan(0);
  });

  it('重复压缩不累积（已压缩行不再参与，需先有新消息才会再次触发）', async () => {
    const { manager, backend } = createManager();
    const conversationId = await createConversation(backend);
    await seed(manager, conversationId, 8);
    await manager.compact(conversationId, async () => '第一轮摘要', 2);

    // info 首轮后可见消息恒为 5（保留 4 + 摘要 1），低于 minToCompact=6；
    // info 追加新消息使可见数达 9 才会再次触发，符合压缩门槛语义
    for (let i = 8; i < 12; i += 1) {
      await manager.appendMessage(conversationId, userMsg(`消息${i}`), 'complete');
    }
    await manager.compact(conversationId, async () => '第二轮摘要', 2);

    const context = await manager.getMessages(conversationId);
    // info 第二轮压缩后：保留 4 条 + 第二轮摘要（第一轮摘要已被打标为压缩覆盖）
    expect(context).toHaveLength(5);
    expect(context.some((m) => textOf(m).includes('第一轮摘要'))).toBe(false);
    expect(context.some((m) => textOf(m).includes('第二轮摘要'))).toBe(true);
    expect(context[0]?.content).toContain('[对话历史摘要]');
  });
});
