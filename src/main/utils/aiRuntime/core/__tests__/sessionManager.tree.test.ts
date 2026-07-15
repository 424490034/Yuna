// info Task 21: 分支树/多模型持久化测试
// info 验证 parentId/siblingsGroupId 写入 backend 并能正确回溯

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

// info 创建测试用 SessionManager 实例
function createManager(): SessionManager {
  const backend = new MemoryBackend();
  return new SessionManager({}, backend, 'test-feature');
}

// info 创建用户消息辅助函数
function userMsg(text: string): ModelMessage {
  return { role: 'user', content: text };
}

// info 创建助手消息辅助函数
function assistantMsg(text: string): ModelMessage {
  return { role: 'assistant', content: text };
}

describe('Task 21: 分支树/多模型持久化', () => {
  // info 21.3: collectTreePathFromBackend 从持久化层回溯分支树路径
  describe('collectTreePathFromBackend', () => {
    // info 测试 1: 创建带 parentId 的消息链（A → B → C），验证从 C 回溯返回 [A, B, C]
    it('应从锚点消息回溯完整分支树路径 (A→B→C)', async () => {
      const manager = createManager();
      const conversationId = 'conv-tree-1';

      // info 创建消息 A（无父节点）
      const msgAId = await manager.appendMessage(
        conversationId,
        userMsg('A'),
        'complete',
      );
      expect(msgAId).toBeDefined();

      // info 创建消息 B，parentId 指向 A
      const msgBId = await manager.appendMessage(
        conversationId,
        assistantMsg('B'),
        'complete',
        { parentId: msgAId },
      );
      expect(msgBId).toBeDefined();

      // info 创建消息 C，parentId 指向 B
      const msgCId = await manager.appendMessage(
        conversationId,
        userMsg('C'),
        'complete',
        { parentId: msgBId },
      );
      expect(msgCId).toBeDefined();

      // info 从 C 回溯路径
      const path = await manager.collectTreePathFromBackend(
        conversationId,
        msgCId!,
      );

      // info 验证路径长度为 3，顺序为 A → B → C
      expect(path).toHaveLength(3);
      expect(path[0].content).toBe('A');
      expect(path[1].content).toBe('B');
      expect(path[2].content).toBe('C');
    });

    // info 测试 2: 无 parentId 的消息，回溯只返回自身
    it('无 parentId 的消息回溯只返回自身', async () => {
      const manager = createManager();
      const conversationId = 'conv-tree-2';

      const msgId = await manager.appendMessage(
        conversationId,
        userMsg('standalone'),
        'complete',
      );

      const path = await manager.collectTreePathFromBackend(
        conversationId,
        msgId!,
      );

      expect(path).toHaveLength(1);
      expect(path[0].content).toBe('standalone');
    });

    // info 测试 3: 不存在的 anchorMessageId 返回空数组
    it('不存在的 anchorMessageId 返回空数组', async () => {
      const manager = createManager();
      const conversationId = 'conv-tree-3';

      await manager.appendMessage(conversationId, userMsg('exists'), 'complete');

      const path = await manager.collectTreePathFromBackend(
        conversationId,
        'non-existent-id',
      );

      expect(path).toEqual([]);
    });
  });

  // info 21.4: 持久化验证 — parentId/siblingsGroupId 写入后保持不变
  describe('持久化字段保持', () => {
    // info 测试 4: parentId 写入后重新读取保持不变
    it('parentId 写入 backend 后重新读取保持不变', async () => {
      const manager = createManager();
      const conversationId = 'conv-persist-1';

      const parentId = await manager.appendMessage(
        conversationId,
        userMsg('parent'),
        'complete',
      );

      await manager.appendMessage(conversationId, assistantMsg('child'), 'complete', {
        parentId: parentId!,
      });

      // info 通过 backend 重新读取验证
      const backend = manager.getBackend()!;
      const messages = await backend.listMessages(conversationId);
      const child = messages.find((m) => m.content === 'child');

      expect(child).toBeDefined();
      expect(child!.parentId).toBe(parentId);
    });

    // info 测试 5: siblingsGroupId 写入后重新读取保持不变
    it('siblingsGroupId 写入 backend 后重新读取保持不变', async () => {
      const manager = createManager();
      const conversationId = 'conv-persist-2';
      const groupId = 'group-abc-123';

      await manager.appendMessage(conversationId, assistantMsg('model-A'), 'complete', {
        siblingsGroupId: groupId,
      });
      await manager.appendMessage(conversationId, assistantMsg('model-B'), 'complete', {
        siblingsGroupId: groupId,
      });

      const backend = manager.getBackend()!;
      const messages = await backend.listMessages(conversationId);
      const groupMessages = messages.filter((m) => m.siblingsGroupId === groupId);

      // info 验证同组消息有 2 条
      expect(groupMessages).toHaveLength(2);
      expect(groupMessages[0].siblingsGroupId).toBe(groupId);
      expect(groupMessages[1].siblingsGroupId).toBe(groupId);
    });

    // info 测试 6: 不传 options 时 parentId/siblingsGroupId 为 undefined
    it('appendMessage 不传 options 时 parentId/siblingsGroupId 为 undefined', async () => {
      const manager = createManager();
      const conversationId = 'conv-persist-3';

      await manager.appendMessage(conversationId, userMsg('no-tree'), 'complete');

      const backend = manager.getBackend()!;
      const messages = await backend.listMessages(conversationId);

      expect(messages).toHaveLength(1);
      expect(messages[0].parentId).toBeUndefined();
      expect(messages[0].siblingsGroupId).toBeUndefined();
    });
  });

  // info 21.1/21.2 集成验证: appendMessageWithTree 不再依赖内存 Map
  describe('appendMessageWithTree 持久化集成', () => {
    // info 测试 7: appendMessageWithTree 将 parentId 写入 backend
    it('appendMessageWithTree 将 parentId 持久化到 backend', async () => {
      const manager = createManager();
      const conversationId = 'conv-integration-1';

      // info 先创建父消息
      const parentId = await manager.appendMessage(
        conversationId,
        userMsg('root'),
        'complete',
      );

      // info 通过 appendMessageWithTree 追加子消息
      const childId = await manager.appendMessageWithTree(
        conversationId,
        assistantMsg('branch-child'),
        { parentId: parentId! },
      );

      // info 验证返回的是真实 backend ID（非模板生成）
      expect(childId).not.toBe('');
      expect(childId).not.toMatch(/^msg-\d+-/);

      // info 验证 parentId 已持久化
      const backend = manager.getBackend()!;
      const messages = await backend.listMessages(conversationId);
      const child = messages.find((m) => m.id === childId);

      expect(child).toBeDefined();
      expect(child!.parentId).toBe(parentId);
    });

    // info 测试 8: appendMessageWithTree 返回真实 backend ID
    it('appendMessageWithTree 返回真实 backend ID', async () => {
      const manager = createManager();
      const conversationId = 'conv-integration-2';

      const messageId = await manager.appendMessageWithTree(
        conversationId,
        userMsg('real-id-test'),
      );

      // info 验证 ID 可在 backend 中找到
      const backend = manager.getBackend()!;
      const msg = await backend.getMessage(messageId);

      expect(msg).toBeDefined();
      expect(msg!.id).toBe(messageId);
      expect(msg!.content).toBe('real-id-test');
    });
  });

  // info collectTreePath 委托 collectTreePathFromBackend 验证
  describe('collectTreePath 委托 backend', () => {
    // info 测试 9: collectTreePath 与 collectTreePathFromBackend 结果一致
    it('collectTreePath 结果与 collectTreePathFromBackend 一致', async () => {
      const manager = createManager();
      const conversationId = 'conv-delegate-1';

      const msgAId = await manager.appendMessage(
        conversationId,
        userMsg('A'),
        'complete',
      );
      const msgBId = await manager.appendMessage(
        conversationId,
        assistantMsg('B'),
        'complete',
        { parentId: msgAId },
      );

      const pathFromMemory = await manager.collectTreePath(conversationId, msgBId!);
      const pathFromBackend = await manager.collectTreePathFromBackend(
        conversationId,
        msgBId!,
      );

      // info 两者结果应一致（都从 backend 回溯）
      expect(pathFromMemory).toHaveLength(pathFromBackend.length);
      expect(pathFromMemory[0].content).toBe(pathFromBackend[0].content);
    });
  });
});
