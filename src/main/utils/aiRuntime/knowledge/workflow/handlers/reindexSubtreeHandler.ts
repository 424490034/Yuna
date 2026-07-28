// info 重新索引子树处理器
// info 重置并重新索引已完成的子树

import { WorkflowJobType, type WorkflowJobHandler } from '../types';
import { registerHandlerFactory } from './types';

function createReindexSubtreeHandler(): WorkflowJobHandler {
  return {
    type: WorkflowJobType.REINDEX_SUBTREE,
    defaultConcurrency: 5,
    timeoutMs: 10 * 60 * 1000, // 10 分钟
    maxRetries: 3,
    retryBaseDelayMs: 2000,

    async execute(job, context) {
      const { baseId, payload } = job;
      const rootItemIds = payload.rootItemIds as string[];

      context.log('info', `Starting reindex-subtree for ${rootItemIds.length} items in base ${baseId}`);

      // info 步骤 1：跳过正在删除的子树
      context.reportProgress(10, 'scanning');
      const items = await loadReindexItems(baseId, rootItemIds);
      const validItems = items.filter((item) => item.status !== 'deleting');

      if (validItems.length === 0) {
        context.log('info', 'No valid items to reindex');
        return { status: 'completed', detail: { reindexedCount: 0 } };
      }

      // info 步骤 2：在锁内重置状态
      context.reportProgress(30, 'deleting');
      const release = await context.acquireLock(baseId);
      try {
        for (const item of validItems) {
          // info 删除向量
          await deleteItemVectors(baseId, item.id);
          // info 删除容器子项
          await deleteItemChildren(baseId, item.id);
          // info 重置状态为 'preparing'
          await resetItemStatus(item.id, 'preparing');
          context.reportProgress(30 + Math.floor((item.index / validItems.length) * 50), 'deleting');
        }

        context.reportProgress(100, 'done');
        return {
          status: 'completed',
          detail: { reindexedCount: validItems.length },
        };
      } finally {
        release();
      }
    },
  };
}

interface ReindexItem {
  id: string;
  status: string;
  index: number;
}

async function loadReindexItems(baseId: string, rootItemIds: string[]): Promise<ReindexItem[]> {
  return rootItemIds.map((id, index) => ({ id, status: 'completed', index }));
}

async function deleteItemVectors(_baseId: string, _itemId: string): Promise<void> {
  return;
}

async function deleteItemChildren(_baseId: string, _itemId: string): Promise<void> {
  return;
}

async function resetItemStatus(_itemId: string, _status: string): Promise<void> {
  return;
}

registerHandlerFactory(WorkflowJobType.REINDEX_SUBTREE, createReindexSubtreeHandler);
export { createReindexSubtreeHandler };