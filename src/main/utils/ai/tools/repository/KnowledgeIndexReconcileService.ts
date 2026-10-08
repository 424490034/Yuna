// info 知识库索引对账与自愈服务
// info 对账目标：检出「主库有分块但索引缺失」「索引内缺正文行 / 缺向量」「正文行指向已删除分块」三类静默失效
// info 这些失效不会抛错，只会让检索静默返回空结果，必须靠对账发现并自愈
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import type { AIKnowledgeItem } from '../../../nodeServer/types/ai/knowledgeType';
import { knowledgeIndexStoreCache } from './KnowledgeIndexStoreCache';
import { jobManager } from './JobManager';
import { aiLogger } from '../../../logger';

// info 索引问题原因
export type KnowledgeIndexIssueReason =
  // info 主库已记录分块，但索引中不存在该材料的任何分块
  | 'missing_index'
  // info 分块缺少 FTS 正文行，全文检索召不回
  | 'missing_search_text'
  // info 分块缺少向量，向量检索召不回
  | 'missing_embedding';

// info 单个知识项的索引问题
export interface KnowledgeIndexItemIssue {
  itemId: string;
  itemName: string;
  chunkCount: number;
  reasons: KnowledgeIndexIssueReason[];
}

// info 单个知识库的索引健康报告
export interface KnowledgeIndexHealth {
  baseId: number;
  baseName: string;
  // info 索引中的分块总数
  unitCount: number;
  // info 主库中已完成知识项的分块总数，用于与 unitCount 对照
  chunkCount: number;
  // info 指向已删除分块的孤立正文行数量
  orphanSearchTextCount: number;
  issues: KnowledgeIndexItemIssue[];
  healthy: boolean;
}

// info 修复结果
export interface KnowledgeIndexRepairResult {
  baseId: number;
  reindexedItemIds: string[];
  removedOrphanSearchText: number;
}

class KnowledgeIndexReconcileServiceClass {
  // info 对账单个知识库
  async inspectBase(baseId: number): Promise<KnowledgeIndexHealth> {
    const base = await AIKnowledgeStore.getKnowledgeDetail(baseId);
    if (!base) {
      throw new Error(`知识库不存在: baseId=${baseId}`);
    }

    const items = await AIKnowledgeStore.getItemsByBaseId(baseId);
    const itemMap = new Map<string, AIKnowledgeItem>(items.map((item) => [item.id, item]));
    const completedItems = items.filter((item) => item.status === 'completed');
    const chunkCount = completedItems.reduce(
      (sum, item) => sum + (item.chunkCount ?? 0),
      0,
    );

    const store = knowledgeIndexStoreCache.get(String(baseId));
    // info 配置了嵌入模型时，正文行未写入向量哈希同样视为缺失向量
    const consistency = store.getConsistency({
      expectEmbedding: Boolean(base.embeddingModelId),
    });

    const indexedMaterialIds = new Set(store.listMaterialIds());
    const unitMaterials = store.getUnitMaterialMap();

    // info 把索引级问题归属到知识项并合并原因，同一知识项只报告一条
    const issueMap = new Map<string, KnowledgeIndexItemIssue>();
    const ensureIssue = (itemId: string, reason: KnowledgeIndexIssueReason): void => {
      const existing = issueMap.get(itemId);
      if (existing) {
        if (!existing.reasons.includes(reason)) {
          existing.reasons.push(reason);
        }
        return;
      }
      const item = itemMap.get(itemId);
      issueMap.set(itemId, {
        itemId,
        itemName: item?.name ?? itemId,
        chunkCount: item?.chunkCount ?? 0,
        reasons: [reason],
      });
    };

    for (const item of completedItems) {
      if (!item.chunkCount) continue;
      if (!indexedMaterialIds.has(item.id)) {
        ensureIssue(item.id, 'missing_index');
      }
    }

    for (const unitId of consistency.missingSearchTextUnitIds) {
      const materialId = unitMaterials.get(unitId);
      if (materialId) {
        ensureIssue(materialId, 'missing_search_text');
      }
    }

    for (const unitId of consistency.missingEmbeddingUnitIds) {
      const materialId = unitMaterials.get(unitId);
      if (materialId) {
        ensureIssue(materialId, 'missing_embedding');
      }
    }

    const issues = [...issueMap.values()];

    return {
      baseId,
      baseName: base.name,
      unitCount: consistency.unitCount,
      chunkCount,
      orphanSearchTextCount: consistency.orphanSearchTextCount,
      issues,
      healthy: issues.length === 0 && consistency.orphanSearchTextCount === 0,
    };
  }

  // info 修复单个知识库：清理孤立正文行 + 对存在问题的知识项入队重索引
  // info precomputed 为已完成的健康报告，避免启动自愈路径重复对账
  async repairBase(
    baseId: number,
    precomputed?: KnowledgeIndexHealth,
  ): Promise<KnowledgeIndexRepairResult> {
    const health = precomputed ?? (await this.inspectBase(baseId));
    const store = knowledgeIndexStoreCache.get(String(baseId));

    let removedOrphanSearchText = 0;
    if (health.orphanSearchTextCount > 0) {
      removedOrphanSearchText = store.deleteOrphanSearchText();
    }

    const reindexedItemIds: string[] = [];
    for (const issue of health.issues) {
      try {
        await jobManager.enqueueJob('reindex-item', baseId, issue.itemId);
        reindexedItemIds.push(issue.itemId);
      } catch (error) {
        aiLogger.warn(
          `[KnowledgeIndexReconcile] 重索引入队失败: baseId=${baseId}, itemId=${issue.itemId}, error=${String(error)}`,
        );
      }
    }

    if (reindexedItemIds.length > 0 || removedOrphanSearchText > 0) {
      aiLogger.warn(
        `[KnowledgeIndexReconcile] 已修复: baseId=${baseId}, 重索引项=${reindexedItemIds.length}, 清理孤立行=${removedOrphanSearchText}`,
      );
    }

    return { baseId, reindexedItemIds, removedOrphanSearchText };
  }

  // info 巡检全部知识库，只返回存在问题的库（用于启动自愈）
  async inspectAllUnhealthy(): Promise<KnowledgeIndexHealth[]> {
    const unhealthy: KnowledgeIndexHealth[] = [];

    try {
      const { list } = await AIKnowledgeStore.getKnowledgeList(1, 1000);
      for (const base of list) {
        try {
          const health = await this.inspectBase(base.id);
          if (!health.healthy) {
            unhealthy.push(health);
          }
        } catch (error) {
          aiLogger.warn(
            `[KnowledgeIndexReconcile] 对账失败: baseId=${base.id}, error=${String(error)}`,
          );
        }
      }
    } catch (error) {
      aiLogger.warn(
        `[KnowledgeIndexReconcile] 知识库列表读取失败: ${String(error)}`,
      );
    }

    return unhealthy;
  }
}

export const knowledgeIndexReconcileService = new KnowledgeIndexReconcileServiceClass();
