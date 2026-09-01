/**
 * @jest-environment node
 */
// info 分支消息模型后端 API 单元测试
// info 测试 MemoryBackend 的 createSibling / setActiveBranch / listMessagesBySiblingsGroupId
// info 以及 messages.ts 中的 handleCreateSibling / handleSetActiveBranch 处理器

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
import type { PersistentMessage } from '../types';

// ─── 辅助函数 ───

// 创建 MemoryBackend 实例 + Topic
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

// 创建一条消息，可指定 role/parentId 等字段
async function createMessage(
  backend: MemoryBackend,
  topicId: string,
  overrides: Partial<Omit<PersistentMessage, 'id' | 'createdAt'>> = {},
): Promise<PersistentMessage> {
  return backend.createMessage({
    topicId,
    role: 'user',
    content: 'test message',
    status: 'complete',
    ...overrides,
  });
}

// ─── createSibling ───

describe('createSibling', () => {
  // 测试用例: 为已有 assistant 消息创建兄弟分支消息
  it('为已有 assistant 消息创建兄弟分支消息', async () => {
    const { backend, topicId } = await setupBackend();
    const source = await createMessage(backend, topicId, { role: 'assistant', content: 'original' });

    const sibling = await backend.createSibling(source.id, { content: 'branch' });

    expect(sibling).toBeDefined();
    expect(sibling.id).not.toBe(source.id);
    expect(sibling.topicId).toBe(topicId);
    expect(sibling.role).toBe('assistant');
    expect(sibling.content).toBe('branch');
    expect(sibling.status).toBe('pending');
  });

  // 测试用例: 新消息继承/分配 siblingsGroupId
  it('新消息继承/分配 siblingsGroupId', async () => {
    const { backend, topicId } = await setupBackend();
    const source = await createMessage(backend, topicId, { role: 'assistant' });

    const sibling = await backend.createSibling(source.id);

    // 新消息有 siblingsGroupId
    expect(sibling.siblingsGroupId).toBeDefined();
    expect(sibling.siblingsGroupId).not.toBe('0');
    // 源消息也获得了 siblingsGroupId
    const updatedSource = await backend.getMessage(source.id);
    expect(updatedSource?.siblingsGroupId).toBe(sibling.siblingsGroupId);
  });

  // 测试用例: 源消息的 isActiveBranch 被设为 0，新消息的 isActiveBranch 为 1
  it('源消息 isActiveBranch=0，新消息 isActiveBranch=1', async () => {
    const { backend, topicId } = await setupBackend();
    const source = await createMessage(backend, topicId, { role: 'assistant' });

    const sibling = await backend.createSibling(source.id);

    const updatedSource = await backend.getMessage(source.id);
    expect(updatedSource?.isActiveBranch).toBe(0);
    expect(sibling.isActiveBranch).toBe(1);
  });

  // 测试用例: 源消息不存在时抛出错误
  it('源消息不存在时抛出错误', async () => {
    const { backend } = await setupBackend();

    await expect(backend.createSibling('nonexistent')).rejects.toThrow('Message nonexistent not found');
  });

  // 测试用例: 为 user 消息创建兄弟分支
  it('为 user 消息创建兄弟分支', async () => {
    const { backend, topicId } = await setupBackend();
    const source = await createMessage(backend, topicId, { role: 'user', content: 'user question' });

    const sibling = await backend.createSibling(source.id, { content: 'alternative question' });

    expect(sibling.role).toBe('user');
    expect(sibling.content).toBe('alternative question');
    expect(sibling.topicId).toBe(topicId);
  });
});

// ─── setActiveBranch ───

describe('setActiveBranch', () => {
  // 测试用例: 切换 topic 的活跃分支，返回路径从 nodeId 到根
  it('切换活跃分支，返回路径从 nodeId 到根', async () => {
    const { backend, topicId } = await setupBackend();

    // 创建消息链: root -> child1 -> child2
    const root = await createMessage(backend, topicId, { role: 'user', content: 'root' });
    const child1 = await createMessage(backend, topicId, {
      parentId: root.id,
      role: 'assistant',
      content: 'child1',
    });
    const child2 = await createMessage(backend, topicId, {
      parentId: child1.id,
      role: 'user',
      content: 'child2',
    });

    const path = await backend.setActiveBranch(topicId, child2.id);

    // 路径包含 child2 -> child1 -> root
    expect(path).toHaveLength(3);
    expect(path[0].id).toBe(root.id);
    expect(path[1].id).toBe(child1.id);
    expect(path[2].id).toBe(child2.id);

    // 路径上消息 isActiveBranch = 1
    for (const msg of path) {
      expect(msg.isActiveBranch).toBe(1);
    }
  });

  // 测试用例: 仅影响指定 topic 的消息
  it('仅影响指定 topic 的消息', async () => {
    const { backend, topicId } = await setupBackend();
    const topic2 = await backend.createTopic({
      assistantId: 'default',
      featureType: 'edge',
      title: 'Other Topic',
      status: 'active',
      permissions: { canView: true, canEdit: true, canDelete: true, canExport: false },
      orderKey: String(Date.now()),
    });

    // 在 topic1 中创建消息链
    const root1 = await createMessage(backend, topicId, { role: 'user' });
    const child1 = await createMessage(backend, topicId, {
      parentId: root1.id,
      role: 'assistant',
    });

    // 在 topic2 中创建消息
    const root2 = await createMessage(backend, topic2.id, { role: 'user' });

    // 切换 topic1 的分支
    await backend.setActiveBranch(topicId, child1.id);

    // topic2 的消息不受影响（isActiveBranch 保持默认 1，未被置 0）
    const topic2Msg = await backend.getMessage(root2.id);
    expect(topic2Msg?.isActiveBranch).toBe(1);
  });

  // 测试用例: 旧路径消息的 isActiveBranch 被设为 0
  it('旧路径消息 isActiveBranch 被设为 0', async () => {
    const { backend, topicId } = await setupBackend();

    // 创建两条分支
    const root = await createMessage(backend, topicId, { role: 'user' });
    const branchA = await createMessage(backend, topicId, {
      parentId: root.id,
      role: 'assistant',
      content: 'branch A',
    });
    const branchB = await createMessage(backend, topicId, {
      parentId: root.id,
      role: 'assistant',
      content: 'branch B',
    });

    // 先切换到 branchA
    await backend.setActiveBranch(topicId, branchA.id);
    expect((await backend.getMessage(branchA.id))?.isActiveBranch).toBe(1);

    // 再切换到 branchB
    await backend.setActiveBranch(topicId, branchB.id);

    // branchA 不再活跃
    const updatedBranchA = await backend.getMessage(branchA.id);
    expect(updatedBranchA?.isActiveBranch).toBe(0);
    // branchB 为活跃
    const updatedBranchB = await backend.getMessage(branchB.id);
    expect(updatedBranchB?.isActiveBranch).toBe(1);
    // 根节点仍是活跃的
    const updatedRoot = await backend.getMessage(root.id);
    expect(updatedRoot?.isActiveBranch).toBe(1);
  });
});

// ─── listMessagesBySiblingsGroupId ───

describe('listMessagesBySiblingsGroupId', () => {
  // 测试用例: 不存在的分组返回空数组
  it('不存在的分组返回空数组', async () => {
    const { backend } = await setupBackend();
    const result = await backend.listMessagesBySiblingsGroupId('nonexistent-group');
    expect(result).toEqual([]);
  });

  // 测试用例: 返回同一 siblingsGroupId 的所有消息
  it('返回同一 siblingsGroupId 的所有消息', async () => {
    const { backend, topicId } = await setupBackend();
    const source = await createMessage(backend, topicId, { role: 'assistant' });

    // 创建两个兄弟消息
    const sibling1 = await backend.createSibling(source.id, { content: 'branch 1' });
    const groupId = sibling1.siblingsGroupId!;
    const sibling2 = await backend.createSibling(source.id, { content: 'branch 2' });

    const result = await backend.listMessagesBySiblingsGroupId(groupId);

    // 应包含源消息（已分配 groupId）和两个兄弟消息
    expect(result.length).toBeGreaterThanOrEqual(3);
    expect(result.every((m) => m.siblingsGroupId === groupId)).toBe(true);
    expect(result.find((m) => m.id === source.id)).toBeDefined();
    expect(result.find((m) => m.id === sibling1.id)).toBeDefined();
    expect(result.find((m) => m.id === sibling2.id)).toBeDefined();
  });

  // 测试用例: 结果按 createdAt 升序排列
  it('结果按 createdAt 升序排列', async () => {
    const { backend, topicId } = await setupBackend();
    const source = await createMessage(backend, topicId, { role: 'assistant' });

    // 创建两个兄弟消息，等待时间戳不同
    const sibling1 = await backend.createSibling(source.id, { content: 'first' });
    await new Promise((r) => setTimeout(r, 10));
    const _sibling2 = await backend.createSibling(source.id, { content: 'second' });

    const groupId = sibling1.siblingsGroupId!;
    const result = await backend.listMessagesBySiblingsGroupId(groupId);

    // 按 createdAt 升序: source (最早), sibling1, sibling2
    expect(result.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < result.length; i++) {
      expect(result[i].createdAt).toBeGreaterThanOrEqual(result[i - 1].createdAt);
    }
  });

  // 测试用例: 不同 siblingsGroupId 的消息互不干扰
  it('不同 siblingsGroupId 的消息互不干扰', async () => {
    const { backend, topicId } = await setupBackend();

    // 创建两个不相关的消息，各自生成独立的 siblingsGroupId
    const msg1 = await createMessage(backend, topicId, { role: 'assistant', content: 'msg1' });
    const sibling1 = await backend.createSibling(msg1.id, { content: 'sibling of msg1' });
    const group1 = sibling1.siblingsGroupId!;

    // info 确保时间戳不同，避免 Date.now() 返回相同值导致 siblingsGroupId 冲突
    await new Promise((r) => setTimeout(r, 10));
    const msg2 = await createMessage(backend, topicId, { role: 'assistant', content: 'msg2' });
    const sibling2 = await backend.createSibling(msg2.id, { content: 'sibling of msg2' });
    const group2 = sibling2.siblingsGroupId!;

    const result1 = await backend.listMessagesBySiblingsGroupId(group1);
    const result2 = await backend.listMessagesBySiblingsGroupId(group2);

    expect(result1.every((m) => m.siblingsGroupId === group1)).toBe(true);
    expect(result2.every((m) => m.siblingsGroupId === group2)).toBe(true);
    // 两个分组不重叠
    const ids1 = new Set(result1.map((m) => m.id));
    const ids2 = new Set(result2.map((m) => m.id));
    for (const id of ids1) {
      expect(ids2.has(id)).toBe(false);
    }
  });
});

// ─── handleCreateSibling / handleSetActiveBranch 处理器 ───

// info mock getSqliteBackend 单例，避免 SQLite 依赖
jest.mock('../index', () => ({
  getSqliteBackend: jest.fn(),
}));

// info mock EdgeAiAgent，避免 import.meta.url 解析失败
jest.mock('../../../../aiRuntime/agents/EdgeAiAgent', () => ({
  getEdgeAiAgent: jest.fn(),
}));

import { getSqliteBackend } from '../index';
import { handleCreateSibling, handleSetActiveBranch } from '../../../../nodeServer/server/edge/ai/messages';

describe('handleCreateSibling', () => {
  let backend: MemoryBackend;

  beforeEach(async () => {
    backend = new MemoryBackend();
    (getSqliteBackend as jest.Mock).mockReturnValue(backend);
  });

  // 测试用例: 成功创建兄弟分支，返回新消息和完整 siblingsGroup
  it('成功创建兄弟分支', async () => {
    const topic = await backend.createTopic({
      assistantId: 'default',
      featureType: 'edge',
      title: 'Test',
      status: 'active',
      permissions: { canView: true, canEdit: true, canDelete: true, canExport: false },
      orderKey: String(Date.now()),
    });
    const source = await createMessage(backend, topic.id, { role: 'assistant', content: 'original' });

    const result = await handleCreateSibling({
      requestBody: {
        body: { id: source.id, content: 'branch content' },
      },
    } as never);

    expect(result.data.message).toBeDefined();
    expect(result.data.message.id).not.toBe(source.id);
    expect(result.data.message.content).toBe('branch content');
    expect(result.data.message.status).toBe('pending');
    expect(result.data.siblingsGroup.length).toBeGreaterThanOrEqual(2);
  });

  // 测试用例: id 为空时返回空结果
  it('id 为空时返回空结果', async () => {
    const result = await handleCreateSibling({
      requestBody: {
        body: { id: '' },
      },
    } as never);

    expect(result.data.message).toBeNull();
    expect(result.data.siblingsGroup).toEqual([]);
  });
});

describe('handleSetActiveBranch', () => {
  let backend: MemoryBackend;

  beforeEach(async () => {
    backend = new MemoryBackend();
    (getSqliteBackend as jest.Mock).mockReturnValue(backend);
  });

  // 测试用例: 成功切换活跃分支，返回 activePath 和 activeNodeId
  it('成功切换活跃分支', async () => {
    const topic = await backend.createTopic({
      assistantId: 'default',
      featureType: 'edge',
      title: 'Test',
      status: 'active',
      permissions: { canView: true, canEdit: true, canDelete: true, canExport: false },
      orderKey: String(Date.now()),
    });
    const root = await createMessage(backend, topic.id, { role: 'user' });
    const child = await createMessage(backend, topic.id, {
      parentId: root.id,
      role: 'assistant',
    });

    const result = await handleSetActiveBranch({
      requestBody: {
        body: { topicId: topic.id, nodeId: child.id },
      },
    } as never);

    expect(result.data.activePath.length).toBe(2);
    expect(result.data.activePath[0].id).toBe(root.id);
    expect(result.data.activePath[1].id).toBe(child.id);
    expect(result.data.activeNodeId).toBe(child.id);
  });

  // 测试用例: topicId 或 nodeId 为空时返回空结果
  it('topicId 或 nodeId 为空时返回空结果', async () => {
    const result = await handleSetActiveBranch({
      requestBody: {
        body: { topicId: '', nodeId: '' },
      },
    } as never);

    expect(result.data.activePath).toEqual([]);
    expect(result.data.activeNodeId).toBe('');
  });
});

// ─── createSibling 级联停用（fork 语义对齐 cherry）───

describe('createSibling 级联停用子孙行', () => {
  // 测试用例: fork 中间 user 消息时，源行及其整棵旧子树被停用
  it('级联停用源行及其子孙行', async () => {
    const { backend, topicId } = await setupBackend();
    const root = await createMessage(backend, topicId, { role: 'user', content: 'root' });
    const a1 = await createMessage(backend, topicId, {
      parentId: root.id,
      role: 'assistant',
      content: 'a1',
    });
    const midUser = await createMessage(backend, topicId, {
      parentId: a1.id,
      role: 'user',
      content: 'q2',
    });
    const a2 = await createMessage(backend, topicId, {
      parentId: midUser.id,
      role: 'assistant',
      content: 'a2',
    });

    const sibling = await backend.createSibling(midUser.id);

    // info 源行与整棵旧子树停用
    expect((await backend.getMessage(midUser.id))?.isActiveBranch).toBe(0);
    expect((await backend.getMessage(a2.id))?.isActiveBranch).toBe(0);
    // info 新兄弟行活跃，root 路径不受影响
    expect((await backend.getMessage(sibling.id))?.isActiveBranch).toBe(1);
    expect((await backend.getMessage(root.id))?.isActiveBranch).toBe(1);
    expect((await backend.getMessage(a1.id))?.isActiveBranch).toBe(1);
  });
});

// ─── deleteMessage 重挂语义（对齐 cherry non-cascade delete）───

describe('deleteMessage 重挂子节点', () => {
  // 测试用例: 删除中间行时，其子节点重挂到被删行的父节点
  it('删除中间行时子节点重挂到祖父', async () => {
    const { backend, topicId } = await setupBackend();
    const root = await createMessage(backend, topicId, { role: 'user', content: 'root' });
    const mid = await createMessage(backend, topicId, {
      parentId: root.id,
      role: 'assistant',
      content: 'a1',
    });
    const leaf = await createMessage(backend, topicId, {
      parentId: mid.id,
      role: 'user',
      content: 'q2',
    });

    await backend.deleteMessage(mid.id);

    // info 被删行消失，子节点重挂到祖父（无孤儿）
    expect(await backend.getMessage(mid.id)).toBeNull();
    const leafAfter = await backend.getMessage(leaf.id);
    expect(leafAfter?.parentId).toBe(root.id);
  });

  // 测试用例: 删除无子节点的叶子行，其余消息不受影响
  it('删除叶子行不影响其他消息', async () => {
    const { backend, topicId } = await setupBackend();
    const root = await createMessage(backend, topicId, { role: 'user' });
    const leaf = await createMessage(backend, topicId, {
      parentId: root.id,
      role: 'assistant',
    });

    await backend.deleteMessage(leaf.id);

    expect(await backend.getMessage(leaf.id)).toBeNull();
    // info root 无父节点（undefined/null 均视为无父）
    expect((await backend.getMessage(root.id))?.parentId).toBeFalsy();
  });
});