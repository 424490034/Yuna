/**
 * KnowledgeIndexReconcileService 索引对账与自愈测试
 *
 * 背景：索引与主库分块不一致（有分块无索引、缺 FTS 正文行、缺向量、残留孤立行）
 * 都不会抛错，只会让检索静默返回空结果。本套件锁定三类失效的检出与修复动作。
 */

jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    getKnowledgeDetail: jest.fn(),
    getItemsByBaseId: jest.fn(),
    getKnowledgeList: jest.fn(),
  },
}));

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('../KnowledgeIndexStoreCache', () => ({
  knowledgeIndexStoreCache: { get: jest.fn() },
}));

jest.mock('../JobManager', () => ({
  jobManager: { enqueueJob: jest.fn() },
}));

import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { knowledgeIndexStoreCache } from '../KnowledgeIndexStoreCache';
import { jobManager } from '../JobManager';
import { knowledgeIndexReconcileService } from '../KnowledgeIndexReconcileService';

// info 构造索引对账桩：默认全部一致
function createStoreMock(options?: {
  unitCount?: number;
  missingSearchTextUnitIds?: string[];
  missingEmbeddingUnitIds?: string[];
  orphanSearchTextCount?: number;
  materialIds?: string[];
  unitMaterials?: Array<[string, string]>;
  removedOrphans?: number;
}) {
  return {
    getConsistency: jest.fn().mockReturnValue({
      unitCount: options?.unitCount ?? 2,
      missingSearchTextUnitIds: options?.missingSearchTextUnitIds ?? [],
      missingEmbeddingUnitIds: options?.missingEmbeddingUnitIds ?? [],
      orphanSearchTextCount: options?.orphanSearchTextCount ?? 0,
    }),
    listMaterialIds: jest.fn().mockReturnValue(options?.materialIds ?? ['item-1']),
    getUnitMaterialMap: jest
      .fn()
      .mockReturnValue(new Map(options?.unitMaterials ?? [])),
    deleteOrphanSearchText: jest.fn().mockReturnValue(options?.removedOrphans ?? 0),
  };
}

const base = {
  id: 1,
  name: '知识库一',
  embeddingModelId: 'local-embedding/qwen3',
};

const item = {
  id: 'item-1',
  baseId: 1,
  type: 'file' as const,
  path: 'a.md',
  name: 'a.md',
  status: 'completed' as const,
  chunkCount: 2,
  createdAt: 0,
  updatedAt: 0,
};

describe('KnowledgeIndexReconcileService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue(base);
    (AIKnowledgeStore.getItemsByBaseId as jest.Mock).mockResolvedValue([item]);
    (jobManager.enqueueJob as jest.Mock).mockResolvedValue({});
  });

  it('索引与主库一致时报告健康', async () => {
    (knowledgeIndexStoreCache.get as jest.Mock).mockReturnValue(createStoreMock());

    const health = await knowledgeIndexReconcileService.inspectBase(1);

    expect(health.healthy).toBe(true);
    expect(health.issues).toEqual([]);
    expect(health.unitCount).toBe(2);
    expect(health.chunkCount).toBe(2);
    // info 配置了嵌入模型时按「应存在向量」校验
    expect(
      (knowledgeIndexStoreCache.get as jest.Mock).mock.results[0].value.getConsistency,
    ).toHaveBeenCalledWith({ expectEmbedding: true });
  });

  it('主库有分块但索引缺失时归属到该知识项', async () => {
    (knowledgeIndexStoreCache.get as jest.Mock).mockReturnValue(
      createStoreMock({ materialIds: [] }),
    );

    const health = await knowledgeIndexReconcileService.inspectBase(1);

    expect(health.healthy).toBe(false);
    expect(health.issues).toHaveLength(1);
    expect(health.issues[0].itemId).toBe('item-1');
    expect(health.issues[0].itemName).toBe('a.md');
    expect(health.issues[0].reasons).toEqual(['missing_index']);
  });

  it('缺正文行与缺向量合并为同一知识项的一条问题', async () => {
    (knowledgeIndexStoreCache.get as jest.Mock).mockReturnValue(
      createStoreMock({
        missingSearchTextUnitIds: ['u1'],
        missingEmbeddingUnitIds: ['u2'],
        unitMaterials: [
          ['u1', 'item-1'],
          ['u2', 'item-1'],
        ],
      }),
    );

    const health = await knowledgeIndexReconcileService.inspectBase(1);

    expect(health.issues).toHaveLength(1);
    expect(health.issues[0].reasons.sort()).toEqual([
      'missing_embedding',
      'missing_search_text',
    ]);
  });

  it('未配置嵌入模型时不把「无向量」判为异常', async () => {
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue({
      ...base,
      embeddingModelId: undefined,
    });
    (knowledgeIndexStoreCache.get as jest.Mock).mockReturnValue(createStoreMock());

    await knowledgeIndexReconcileService.inspectBase(1);

    expect(
      (knowledgeIndexStoreCache.get as jest.Mock).mock.results[0].value.getConsistency,
    ).toHaveBeenCalledWith({ expectEmbedding: false });
  });

  it('存在残留索引行时报告不健康', async () => {
    (knowledgeIndexStoreCache.get as jest.Mock).mockReturnValue(
      createStoreMock({ orphanSearchTextCount: 3 }),
    );

    const health = await knowledgeIndexReconcileService.inspectBase(1);

    expect(health.healthy).toBe(false);
    expect(health.orphanSearchTextCount).toBe(3);
    expect(health.issues).toEqual([]);
  });

  it('修复时对问题知识项入队重索引', async () => {
    const store = createStoreMock({ materialIds: [] });
    (knowledgeIndexStoreCache.get as jest.Mock).mockReturnValue(store);

    const health = await knowledgeIndexReconcileService.inspectBase(1);
    const repair = await knowledgeIndexReconcileService.repairBase(1, health);

    expect(repair.reindexedItemIds).toEqual(['item-1']);
    expect(jobManager.enqueueJob).toHaveBeenCalledWith('reindex-item', 1, 'item-1');
  });

  it('修复时清理残留索引行', async () => {
    const store = createStoreMock({ orphanSearchTextCount: 2, removedOrphans: 2 });
    (knowledgeIndexStoreCache.get as jest.Mock).mockReturnValue(store);

    const health = await knowledgeIndexReconcileService.inspectBase(1);
    const repair = await knowledgeIndexReconcileService.repairBase(1, health);

    expect(store.deleteOrphanSearchText).toHaveBeenCalled();
    expect(repair.removedOrphanSearchText).toBe(2);
    expect(jobManager.enqueueJob).not.toHaveBeenCalled();
  });

  it('巡检只返回存在问题的知识库', async () => {
    (AIKnowledgeStore.getKnowledgeList as jest.Mock).mockResolvedValue({
      list: [
        { id: 1, name: '健康库', embeddingModelId: undefined },
        { id: 2, name: '问题库', embeddingModelId: 'local-embedding/qwen3' },
      ],
      total: 2,
    });
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockImplementation(
      async (id: number) =>
        id === 1
          ? { id: 1, name: '健康库', embeddingModelId: undefined }
          : { id: 2, name: '问题库', embeddingModelId: 'local-embedding/qwen3' },
    );
    (AIKnowledgeStore.getItemsByBaseId as jest.Mock).mockImplementation(
      async (id: number) => (id === 1 ? [item] : [{ ...item, id: 'item-2' }]),
    );
    (knowledgeIndexStoreCache.get as jest.Mock).mockImplementation((baseId: string) =>
      baseId === '1'
        ? createStoreMock()
        : createStoreMock({ materialIds: [] }),
    );

    const unhealthy = await knowledgeIndexReconcileService.inspectAllUnhealthy();

    expect(unhealthy).toHaveLength(1);
    expect(unhealthy[0].baseId).toBe(2);
  });
});
