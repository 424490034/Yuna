// info 知识项批量重新索引 API handler
// info 批量重新索引知识项，异步执行
import { LogicFuncProps } from '../../../router';
import { knowledgeWorkflowService } from '../../../../ai/tools/repository/KnowledgeWorkflowService';
import { aiLogger } from '../../../../logger';

type AIKnowledgeItemBatchReindexProps = LogicFuncProps<
  { successCount: number; failedCount: number; failedIds: string[] },
  { baseId: number; itemIds: string[] }
>;

// info 批量重新索引知识项（异步执行，每项独立触发重新索引）
export default async function (requestData: AIKnowledgeItemBatchReindexProps) {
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

  // info 遍历每个知识项，触发重新索引
  for (const itemId of itemIds) {
    try {
      const result = await knowledgeWorkflowService.reindexItems({ baseId, itemId });
      if (result.success) {
        successCount++;
      } else {
        failedCount++;
        failedIds.push(itemId);
        aiLogger.warn(`[itemBatchReindex] 重新索引失败: itemId=${itemId}, error=${result.error}`);
      }
    } catch (err) {
      failedCount++;
      failedIds.push(itemId);
      aiLogger.error(`[itemBatchReindex] 重新索引异常: itemId=${itemId}, error=${String(err)}`);
    }
  }

  return {
    successCount,
    failedCount,
    failedIds,
  };
}