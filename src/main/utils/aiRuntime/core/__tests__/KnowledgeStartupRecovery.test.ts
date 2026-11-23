// info KnowledgeStartupRecovery 单元测试
// info 测试：中断项被正确标记为 failed、已完成项不受影响、无中断项时返回 zero 结果
jest.mock('../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    querySql: jest.fn(),
    updateItem: jest.fn(),
  },
}));

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 索引对账自愈依赖链（含 sqlite 索引库）与恢复统计无关，本用例固定返回空结果
jest.mock('../../../ai/tools/repository/KnowledgeIndexReconcileService', () => ({
  knowledgeIndexReconcileService: {
    inspectAllUnhealthy: jest.fn().mockResolvedValue([]),
    repairBase: jest.fn().mockResolvedValue({
      baseId: 0,
      reindexedItemIds: [],
      removedOrphanSearchText: 0,
    }),
  },
}));

import { KnowledgeStartupRecovery } from '../KnowledgeStartupRecovery';
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import type { AIKnowledgeItem } from '../../../nodeServer/types/ai/knowledgeType';

describe('KnowledgeStartupRecovery', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    KnowledgeStartupRecovery.resetIndexHealForTests();
  });

  // info 等待延后的索引对账完成并复位，避免宏任务悬挂到下一个用例
  afterEach(async () => {
    const pendingHeal = KnowledgeStartupRecovery.getIndexHealPromise();
    if (pendingHeal) {
      await pendingHeal;
    }
    KnowledgeStartupRecovery.resetIndexHealForTests();
  });

  // info 测试：中断项被正确标记为 failed
  it('应将中断状态项标记为 failed', async () => {
    // 模拟中断状态的知识项
    const mockItems: AIKnowledgeItem[] = [
      {
        id: 'item-1',
        baseId: 1,
        type: 'file',
        path: '/test/file1.md',
        name: 'file1.md',
        status: 'processing',
        chunkCount: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      {
        id: 'item-2',
        baseId: 1,
        type: 'file',
        path: '/test/file2.md',
        name: 'file2.md',
        status: 'reading',
        chunkCount: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      {
        id: 'item-3',
        baseId: 2,
        type: 'file',
        path: '/test/file3.md',
        name: 'file3.md',
        status: 'embedding',
        chunkCount: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ];

    // 模拟 querySql 返回中断项
    (AIKnowledgeStore.querySql as jest.Mock).mockResolvedValue({
      list: mockItems,
      total: mockItems.length,
    });

    // 模拟 updateItem 成功
    (AIKnowledgeStore.updateItem as jest.Mock).mockResolvedValue(true);

    // 执行恢复
    const result = await KnowledgeStartupRecovery.run();

    // 验证结果
    expect(result.total).toBe(3);
    expect(result.recovered).toBe(3);
    expect(result.failed).toBe(0);

    // 验证每个中断项都被更新为 failed
    expect(AIKnowledgeStore.updateItem).toHaveBeenCalledTimes(3);
    expect(AIKnowledgeStore.updateItem).toHaveBeenCalledWith('item-1', {
      status: 'failed',
      error: '索引进程中断（启动恢复）',
    });
    expect(AIKnowledgeStore.updateItem).toHaveBeenCalledWith('item-2', {
      status: 'failed',
      error: '索引进程中断（启动恢复）',
    });
    expect(AIKnowledgeStore.updateItem).toHaveBeenCalledWith('item-3', {
      status: 'failed',
      error: '索引进程中断（启动恢复）',
    });
  });

  // info 测试：已完成项不受影响
  it('不应影响已完成状态的知识项', async () => {
    // 模拟只有已完成项
    (AIKnowledgeStore.querySql as jest.Mock).mockResolvedValue({
      list: [],
      total: 0,
    });

    const result = await KnowledgeStartupRecovery.run();

    // 验证结果为零
    expect(result.total).toBe(0);
    expect(result.recovered).toBe(0);
    expect(result.failed).toBe(0);

    // 验证 updateItem 未被调用
    expect(AIKnowledgeStore.updateItem).not.toHaveBeenCalled();
  });

  // info 测试：无中断项时返回 zero 结果
  it('无中断项时应返回零值结果', async () => {
    // 模拟空结果
    (AIKnowledgeStore.querySql as jest.Mock).mockResolvedValue({
      list: [],
      total: 0,
    });

    const result = await KnowledgeStartupRecovery.run();

    expect(result.total).toBe(0);
    expect(result.recovered).toBe(0);
    expect(result.failed).toBe(0);
    expect(AIKnowledgeStore.updateItem).not.toHaveBeenCalled();
  });

  // info 测试：部分更新失败时正确统计
  it('部分更新失败时应正确统计', async () => {
    const mockItems: AIKnowledgeItem[] = [
      {
        id: 'item-1',
        baseId: 1,
        type: 'file',
        path: '/test/file1.md',
        name: 'file1.md',
        status: 'processing',
        chunkCount: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      {
        id: 'item-2',
        baseId: 1,
        type: 'file',
        path: '/test/file2.md',
        name: 'file2.md',
        status: 'reading',
        chunkCount: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ];

    (AIKnowledgeStore.querySql as jest.Mock).mockResolvedValue({
      list: mockItems,
      total: mockItems.length,
    });

    // 第一个成功，第二个失败
    (AIKnowledgeStore.updateItem as jest.Mock)
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(new Error('数据库错误'));

    const result = await KnowledgeStartupRecovery.run();

    expect(result.total).toBe(2);
    expect(result.recovered).toBe(1);
    expect(result.failed).toBe(1);
  });

  // info 测试：查询失败时返回零值结果
  it('查询失败时应返回零值结果', async () => {
    (AIKnowledgeStore.querySql as jest.Mock).mockRejectedValue(
      new Error('数据库连接失败'),
    );

    const result = await KnowledgeStartupRecovery.run();

    expect(result.total).toBe(0);
    expect(result.recovered).toBe(0);
    expect(result.failed).toBe(0);
  });
});