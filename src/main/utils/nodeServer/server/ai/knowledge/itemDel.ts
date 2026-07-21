// info 知识项删除 API handler
// info 通过 KnowledgeWorkflowService 编排执行，包含状态验证和任务入队
import { LogicFuncProps } from '../../../router';
import { knowledgeWorkflowService } from '../../../../ai/tools/repository/KnowledgeWorkflowService';

type AIKnowledgeItemDelProps = LogicFuncProps<void, { id: string; baseId: number }>;

// info 删除知识项（异步执行，同时清理关联的知识块和向量索引）
export default async function (requestData: AIKnowledgeItemDelProps) {
  const {
    requestBody: {
      body: { id, baseId },
    },
  } = requestData;

  const result = await knowledgeWorkflowService.deleteItems({ baseId, itemId: id });

  if (!result.success) {
    throw new Error(result.error);
  }

  return result.data;
}