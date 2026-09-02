/**
 * @jest-environment node
 */
// info live-stream-steer Task 1: sessionManager 消息能力扩展测试
// info 覆盖：appendMessage 透传 modelId 到 backend；getMessage 公开查询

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

describe('live-stream-steer: sessionManager 消息能力扩展', () => {
  // 测试用例: appendMessage options.modelId 透传到 backend（D9 steer 行模型快照）
  it('appendMessage 透传 modelId', async () => {
    const manager = createManager();
    const conversationId = 'conv-steer-1';

    const messageId = await manager.appendMessage(
      conversationId,
      userMsg('steer 消息'),
      'complete',
      { modelId: 'model-x' },
    );
    expect(messageId).toBeDefined();

    const fetched = await manager.getMessage(messageId!);
    expect(fetched).not.toBeNull();
    expect(fetched?.modelId).toBe('model-x');
    expect(fetched?.content).toBe('steer 消息');
  });

  // 测试用例: getMessage 查询不存在的消息返回 null
  it('getMessage 不存在返回 null', async () => {
    const manager = createManager();

    const fetched = await manager.getMessage('not-exist-id');
    expect(fetched).toBeNull();
  });

  // 测试用例: appendMessage 不带 modelId 时行为不变（行上 modelId 为空）
  it('不传 modelId 行为不变', async () => {
    const manager = createManager();
    const conversationId = 'conv-steer-2';

    const messageId = await manager.appendMessage(
      conversationId,
      userMsg('普通消息'),
      'complete',
    );

    const fetched = await manager.getMessage(messageId!);
    expect(fetched).not.toBeNull();
    expect(fetched?.modelId).toBeUndefined();
  });

  // 测试用例: getActiveBranchMessages 按 id 排除行（D8 steer 续跑轮上下文过滤）
  it('getActiveBranchMessages 排除指定消息行', async () => {
    const manager = createManager();
    const conversationId = 'conv-steer-3';

    // info 构造 user → assistant → steer user 三行历史
    await manager.appendMessage(conversationId, userMsg('第一问'), 'complete');
    await manager.appendMessage(
      conversationId,
      { role: 'assistant', content: '第一答' },
      'complete',
    );
    const steerId = await manager.appendMessage(
      conversationId,
      userMsg('steer 插话'),
      'complete',
    );

    // info 不排除：上下文含 steer 行
    const full = await manager.getActiveBranchMessages(conversationId);
    expect(full.map((m) => m.content)).toEqual([
      '第一问',
      '第一答',
      'steer 插话',
    ]);

    // info D8：排除 steer 行（其文本经 userMessage 参数注入，只出现一次）
    const filtered = await manager.getActiveBranchMessages(conversationId, [
      steerId!,
    ]);
    expect(filtered.map((m) => m.content)).toEqual(['第一问', '第一答']);
  });
});
