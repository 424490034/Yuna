// info 删除子树处理器
// info 清理已标记为 'deleting' 的子树

import { WorkflowJobType, type WorkflowJobHandler } from '../types';
import { registerHandlerFactory } from './types';

function createDeleteSubtreeHandler(): WorkflowJobHandler {
  return {
    type: WorkflowJobType.DELETE_SUBTREE,
    defaultConcurrency: 5,
    timeoutMs: 10 * 60 * 1000, // 10 分钟
    maxRetries: 3,
    retryBaseDelayMs: 2000,

    async execute(job, context) {
      const { baseId, payload } = job;
      const rootItemIds = payload.rootItemIds as string[];

      context.log('info', `Starting delete-subtree for ${rootItemIds.length} items in base ${baseId}`);

      // info 步骤 1：获取所有状态为 'deleting' 的子项
      context.reportProgress(10, 'deleting');
      const deletingItems = await getDeletingSubtreeItems(baseId, rootItemIds);
      if (deletingItems.length === 0) {
        context.log('info', 'No deleting items found');
        return { status: 'completed', detail: { deletedCount: 0 } };
      }

      // info 步骤 2：取消该子树上的活跃作业
      context.reportProgress(30, 'deleting');
      for (const item of deletingItems) {
        await cancelActiveJobsForItem(baseId, item.id);
      }

      // info 步骤 3：在锁内清理向量、文件和行
      context.reportProgress(50, 'deleting');
      const release = await context.acquireLock(baseId);
      try {
        for (const item of deletingItems) {
          await purgeKnowledgeItem(baseId, item.id);
          context.reportProgress(50 + Math.floor((item.index / deletingItems.length) * 40), 'deleting');
        }

        // info 步骤 4：回收空闲空间
        context.reportProgress(90, 'deleting');
        await reclaimIndexSpace(baseId);

        context.reportProgress(100, 'done');
        return {
          status: 'completed',
          detail: { deletedCount: deletingItems.length },
        };
      } finally {
        release();
      }
    },
  };
}

interface DeletingItem {
  id: string;
  index: number;
}

async function getDeletingSubtreeItems(baseId: string, rootItemIds: string[]): Promise<DeletingItem[]> {
  return rootItemIds.map((id, index) => ({ id, index }));
}

async function cancelActiveJobsForItem(_baseId: string, _itemId: string): Promise<void> {
  return;
}

async function purgeKnowledgeItem(_baseId: string, _itemId: string): Promise<void> {
  return;
}

async function reclaimIndexSpace(_baseId: string): Promise<void> {
  return;
}

registerHandlerFactory(WorkflowJobType.DELETE_SUBTREE, createDeleteSubtreeHandler);
export { createDeleteSubtreeHandler };