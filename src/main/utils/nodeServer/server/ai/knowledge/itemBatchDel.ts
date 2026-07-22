// info 知识项批量删除 API handler
// info 批量入队删除任务，异步清理知识项及其关联的知识块和向量索引
import { LogicFuncProps } from '../../../router';
import { jobManager } from '../../../../ai/tools/repository/JobManager';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { aiLogger } from '../../../../logger';

type AIKnowledgeItemBatchDelProps = LogicFuncProps<
  { successCount: number; failedCount: number; failedIds: string[] },
  { baseId: number; itemIds: string[] }
>;

// info 批量删除知识项（异步执行，每项独立入队删除任务）
export default async function (requestData: AIKnowledgeItemBatchDelProps) {
  const {
    requestBody: {
      body: { baseId, itemIds },
    },
  } = requestData;

  if (!itemIds || itemIds.length === 0) {
    throw new Error('itemIds 不能为空');
  }

  let successCount = 0;
  let failedCount = 0;
  const failedIds: string[] = [];

  // info 遍历每个知识项，验证归属后入队删除任务
  for (const itemId of itemIds) {
    try {
      // info 验证知识项存在且属于指定知识库
      const item = await AIKnowledgeStore.getItemById(itemId);
      if (!item) {
        failedCount++;
        failedIds.push(itemId);
        aiLogger.warn(`[itemBatchDel] 知识项不存在: itemId=${itemId}`);
        continue;
      }
      if (item.baseId !== baseId) {
        failedCount++;
        failedIds.push(itemId);
        aiLogger.warn(`[itemBatchDel] 知识项不属于该知识库: itemId=${itemId}`);
        continue;
      }

      // info 入队删除任务
      await jobManager.enqueueJob(
        'delete-item',
        baseId,
        itemId,
        `batch-delete-${baseId}-${itemId}-${Date.now()}`,
      );
      successCount++;
    } catch (err) {
      failedCount++;
      failedIds.push(itemId);
      aiLogger.error(`[itemBatchDel] 删除任务入队失败: itemId=${itemId}, error=${String(err)}`);
    }
  }

  return {
    successCount,
    failedCount,
    failedIds,
  };
}