/**
 * @jest-environment node
 */
// info 启动恢复顺序单测：中断项标记先行、重量级索引对账延后到启动之后

const mockEvents: string[] = [];
const mockInspectAllUnhealthy = jest.fn();

jest.mock('../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    querySql: jest.fn(),
    updateItem: jest.fn(),
  },
}));

jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('../../../ai/tools/repository/KnowledgeIndexReconcileService', () => ({
  knowledgeIndexReconcileService: {
    inspectAllUnhealthy: () => mockInspectAllUnhealthy(),
    repairBase: jest.fn(),
  },
}));

import { KnowledgeStartupRecovery } from '../KnowledgeStartupRecovery';
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import type { AIKnowledgeItem } from '../../../nodeServer/types/ai/knowledgeType';

// info 构造一个处于中断状态的知识项
const buildInterruptedItem = (): AIKnowledgeItem => ({
  id: 'item-1',
  baseId: 1,
  type: 'file',
  path: '/test/file1.md',
  name: 'file1.md',
  status: 'embedding',
  chunkCount: 0,
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

describe('KnowledgeStartupRecovery 执行顺序', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockEvents.length = 0;
    KnowledgeStartupRecovery.resetIndexHealForTests();

    (AIKnowledgeStore.querySql as jest.Mock).mockResolvedValue({
      list: [buildInterruptedItem()],
      total: 1,
    });
    (AIKnowledgeStore.updateItem as jest.Mock).mockImplementation(async () => {
      mockEvents.push('mark');
      return true;
    });
    mockInspectAllUnhealthy.mockImplementation(async () => {
      mockEvents.push('heal');
      return [];
    });
  });

  afterEach(async () => {
    const pendingHeal = KnowledgeStartupRecovery.getIndexHealPromise();
    if (pendingHeal) {
      await pendingHeal;
    }
    KnowledgeStartupRecovery.resetIndexHealForTests();
  });

  it('先完成中断项标记，索引对账由注入调度器延后触发', async () => {
    // info 捕获调度任务以便验证「先返回、后对账」
    let scheduledTask: (() => void) | null = null;

    const result = await KnowledgeStartupRecovery.run({
      schedule: (task) => {
        scheduledTask = task;
      },
    });

    // info 恢复返回时只完成了快速标记，重活尚未开始
    expect(mockEvents).toEqual(['mark']);
    expect(result.recovered).toBe(1);
    expect(result.indexHealScheduled).toBe(true);
    expect(scheduledTask).not.toBeNull();

    // info 触发延后任务后，索引对账才执行
    scheduledTask!();
    await KnowledgeStartupRecovery.getIndexHealPromise();
    expect(mockEvents).toEqual(['mark', 'heal']);
    expect(mockInspectAllUnhealthy).toHaveBeenCalledTimes(1);
  });

  it('默认调度（下一宏任务）同样晚于恢复返回', async () => {
    const result = await KnowledgeStartupRecovery.run();

    // info 微任务阶段对账尚未运行
    expect(mockEvents).toEqual(['mark']);
    expect(result.indexHealScheduled).toBe(true);

    // info 等待默认宏任务后，对账完成
    await KnowledgeStartupRecovery.getIndexHealPromise();
    expect(mockEvents).toEqual(['mark', 'heal']);
  });

  it('deferIndexHeal=false 时同步完成对账并回填统计', async () => {
    const result = await KnowledgeStartupRecovery.run({ deferIndexHeal: false });

    expect(mockEvents).toEqual(['mark', 'heal']);
    expect(result.indexHealScheduled).toBe(false);
    expect(result.inconsistentItems).toBe(0);
    expect(KnowledgeStartupRecovery.getIndexHealPromise()).toBeNull();
  });

  it('未运行时不存在进行中的对账 Promise', () => {
    KnowledgeStartupRecovery.resetIndexHealForTests();
    expect(KnowledgeStartupRecovery.getIndexHealPromise()).toBeNull();
  });
});
