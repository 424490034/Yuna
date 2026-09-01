/**
 * @jest-environment node
 */
// info appendSiblingAssistant 单元测试（regenerate-message 语义，对齐 cherry-studio）
// info 覆盖：锚点下创建 assistant 占位、siblings group 继承/分配/回填、非法锚点拒绝

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { SessionManager } from '../../sessionManager';
import { MemoryBackend } from '../MemoryBackend';
import type { PersistentMessage } from '../types';

// info 辅助：创建 SessionManager（MemoryBackend 注入）+ Topic
async function setup(): Promise<{
  manager: SessionManager;
  backend: MemoryBackend;
  topicId: string;
}> {
  const backend = new MemoryBackend();
  const manager = new SessionManager(undefined, backend, 'edge');
  const topic = await backend.createTopic({
    assistantId: 'default',
    featureType: 'edge',
    title: 'Test',
    status: 'active',
    permissions: { canView: true, canEdit: true, canDelete: true, canExport: false },
    orderKey: String(Date.now()),
  });
  return { manager, backend, topicId: topic.id };
}

// info 辅助：创建一条 user/assistant 消息
async function createMessage(
  backend: MemoryBackend,
  topicId: string,
  overrides: Partial<Omit<PersistentMessage, 'id' | 'createdAt'>> = {},
): Promise<PersistentMessage> {
  return backend.createMessage({
    topicId,
    role: 'user',
    content: 'user question',
    status: 'complete',
    ...overrides,
  });
}

describe('appendSiblingAssistant', () => {
  // info 锚点下创建 assistant 占位：parentId 指向锚点，分配新 siblingsGroupId
  it('在 user 锚点下创建 assistant 占位并分配新组', async () => {
    const { manager, backend, topicId } = await setup();
    const anchor = await createMessage(backend, topicId, { role: 'user', content: 'question' });

    const assistantId = await manager.appendSiblingAssistant(
      topicId,
      anchor.id,
      'pending',
    );

    expect(assistantId).toBeDefined();
    const assistant = await backend.getMessage(assistantId as string);
    expect(assistant?.role).toBe('assistant');
    expect(assistant?.parentId).toBe(anchor.id);
    expect(assistant?.status).toBe('pending');
    expect(assistant?.siblingsGroupId).toBeTruthy();
  });

  // info 锚点下已有带组子消息时继承组 ID（不回填）
  it('继承已有子消息的 siblingsGroupId', async () => {
    const { manager, backend, topicId } = await setup();
    const anchor = await createMessage(backend, topicId, { role: 'user' });
    const existing = await createMessage(backend, topicId, {
      role: 'assistant',
      content: '',
      parentId: anchor.id,
      siblingsGroupId: '12345',
    });

    const assistantId = await manager.appendSiblingAssistant(
      topicId,
      anchor.id,
      'pending',
    );

    const assistant = await backend.getMessage(assistantId as string);
    expect(assistant?.siblingsGroupId).toBe('12345');
    // info 既有子消息组 ID 不变
    const existingAfter = await backend.getMessage(existing.id);
    expect(existingAfter?.siblingsGroupId).toBe('12345');
  });

  // info 历史子消息无组时分配新组并回填，保证与新占位同组
  it('历史子消息无组时回填同组', async () => {
    const { manager, backend, topicId } = await setup();
    const anchor = await createMessage(backend, topicId, { role: 'user' });
    const legacy = await createMessage(backend, topicId, {
      role: 'assistant',
      content: 'legacy reply',
      parentId: anchor.id,
      // info 未设置 siblingsGroupId（createSibling 分配前的历史数据形态）
    });

    const assistantId = await manager.appendSiblingAssistant(
      topicId,
      anchor.id,
      'pending',
    );

    const assistant = await backend.getMessage(assistantId as string);
    const legacyAfter = await backend.getMessage(legacy.id);
    // info 新占位与历史子消息同组，分支切换可用
    expect(assistant?.siblingsGroupId).toBeTruthy();
    expect(legacyAfter?.siblingsGroupId).toBe(assistant?.siblingsGroupId);
  });

  // info 锚点为 assistant 角色时拒绝（regenerate 锚点必须是 user 行）
  it('锚点为 assistant 角色时返回 undefined', async () => {
    const { manager, backend, topicId } = await setup();
    const assistantAnchor = await createMessage(backend, topicId, {
      role: 'assistant',
    });

    const result = await manager.appendSiblingAssistant(
      topicId,
      assistantAnchor.id,
      'pending',
    );

    expect(result).toBeUndefined();
  });

  // info 锚点不存在时返回 undefined
  it('锚点不存在时返回 undefined', async () => {
    const { manager, topicId } = await setup();

    const result = await manager.appendSiblingAssistant(
      topicId,
      'nonexistent-id',
      'pending',
    );

    expect(result).toBeUndefined();
  });

  // info 原位重试：锚点下最新失败 assistant 行被重置复用，不新建行（cherry retryMessageId 语义）
  it('失败 assistant 行原位重试', async () => {
    const { manager, backend, topicId } = await setup();
    const anchor = await createMessage(backend, topicId, { role: 'user', content: 'q' });
    const failed = await createMessage(backend, topicId, {
      role: 'assistant',
      content: '',
      status: 'error',
      parentId: anchor.id,
    });

    const assistantId = await manager.appendSiblingAssistant(
      topicId,
      anchor.id,
      'pending',
    );

    // info 复用同一行（身份保持），重置为 pending 且重新激活
    expect(assistantId).toBe(failed.id);
    const row = await backend.getMessage(failed.id);
    expect(row?.status).toBe('pending');
    expect(row?.content).toBe('');
    expect(row?.isActiveBranch).toBe(1);
  });

  // info 正常 assistant 行不触发原位重试（新建兄弟分支）
  it('正常 assistant 行新建兄弟分支', async () => {
    const { manager, backend, topicId } = await setup();
    const anchor = await createMessage(backend, topicId, { role: 'user', content: 'q' });
    const ok = await createMessage(backend, topicId, {
      role: 'assistant',
      content: 'ok',
      status: 'complete',
      parentId: anchor.id,
    });

    const assistantId = await manager.appendSiblingAssistant(
      topicId,
      anchor.id,
      'pending',
    );

    expect(assistantId).not.toBe(ok.id);
    expect((await backend.getMessage(ok.id))?.isActiveBranch).toBe(0);
  });

  // info G2: 新占位成为活跃末端，旧兄弟行 isActiveBranch 被停用
  it('创建后停用旧兄弟行', async () => {
    const { manager, backend, topicId } = await setup();
    const anchor = await createMessage(backend, topicId, { role: 'user' });
    const oldAssistant = await createMessage(backend, topicId, {
      role: 'assistant',
      content: 'old reply',
      parentId: anchor.id,
    });

    const assistantId = await manager.appendSiblingAssistant(
      topicId,
      anchor.id,
      'pending',
    );

    const oldAfter = await backend.getMessage(oldAssistant.id);
    expect(oldAfter?.isActiveBranch).toBe(0);
    const newAfter = await backend.getMessage(assistantId as string);
    expect(newAfter?.isActiveBranch).toBe(1);
  });

  // info G2: getActiveBranchMessages 仅返回活跃路径（排除被停用的旧兄弟行）
  it('getActiveBranchMessages 排除被停用的旧兄弟行', async () => {
    const { manager, backend, topicId } = await setup();
    const anchor = await createMessage(backend, topicId, { role: 'user', content: 'q1' });
    await createMessage(backend, topicId, {
      role: 'assistant',
      content: 'old reply',
      parentId: anchor.id,
    });

    const assistantId = await manager.appendSiblingAssistant(
      topicId,
      anchor.id,
      'pending',
    );
    await backend.updateMessage(assistantId as string, {
      content: 'new reply',
      status: 'complete',
    });

    const active = await manager.getActiveBranchMessages(topicId);
    const contents = active.map((m) => m.content);
    // info 活跃路径：锚点 user + 新 assistant；旧 assistant 已被排除
    expect(contents).toContain('q1');
    expect(contents).toContain('new reply');
    expect(contents).not.toContain('old reply');
  });

  // info H3: 连续 assistant 行合并为一条（审批续轮跳过合成 user 行后的规范化）
  it('合并连续 assistant 行', async () => {
    const { manager, backend, topicId } = await setup();
    const anchor = await createMessage(backend, topicId, { role: 'user', content: 'q' });
    await createMessage(backend, topicId, {
      role: 'assistant',
      content: 'part 1',
      parentId: anchor.id,
    });
    await createMessage(backend, topicId, {
      role: 'assistant',
      content: 'part 2',
      parentId: anchor.id,
    });

    const active = await manager.getActiveBranchMessages(topicId);

    // info 两条连续 assistant 合并为一条，内容按序拼接
    expect(active).toHaveLength(2);
    expect(active[0]).toMatchObject({ role: 'user', content: 'q' });
    expect(active[1].role).toBe('assistant');
    expect(active[1].content).toContain('part 1');
    expect(active[1].content).toContain('part 2');
  });

  // info Full 变体：会话历史加载同样只取活跃路径（含 id/parts 完整结构）
  it('getActiveBranchMessagesFull 过滤停用行', async () => {
    const { manager, backend, topicId } = await setup();
    const anchor = await createMessage(backend, topicId, { role: 'user', content: 'q1' });
    await createMessage(backend, topicId, { role: 'assistant', content: 'old', parentId: anchor.id });
    const assistantId = await manager.appendSiblingAssistant(topicId, anchor.id, 'pending');
    await backend.updateMessage(assistantId as string, { content: 'new', status: 'complete' });

    const full = await manager.getActiveBranchMessagesFull(topicId);
    const contents = full.map((m) => m.content);
    expect(contents).toContain('q1');
    expect(contents).toContain('new');
    expect(contents).not.toContain('old');
    // info 完整结构：含 id/parts 字段
    expect(full[0].id).toBeDefined();
  });
});
