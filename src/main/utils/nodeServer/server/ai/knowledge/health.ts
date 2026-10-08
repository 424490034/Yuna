// info 知识库索引健康检查 / 一键修复 API handler
// info repair 为 true 时执行修复：清理孤立正文行 + 对存在问题的知识项入队重索引
import { LogicFuncProps } from '../../../router';
import { knowledgeIndexReconcileService } from '../../../../ai/tools/repository/KnowledgeIndexReconcileService';
import type {
  KnowledgeIndexHealth,
  KnowledgeIndexRepairResult,
} from '../../../../ai/tools/repository/KnowledgeIndexReconcileService';
import { createError } from '../../../../ai/errors/errors';

// info 健康检查请求体
export type AIKnowledgeHealthRequest = {
  baseId: number;
  repair?: boolean;
};

// info 健康检查响应
export type AIKnowledgeHealthResponse = {
  health: KnowledgeIndexHealth;
  repair?: KnowledgeIndexRepairResult;
};

type AIKnowledgeHealthProps = LogicFuncProps<
  AIKnowledgeHealthResponse,
  AIKnowledgeHealthRequest
>;

// info 索引健康检查 / 修复
export default async function (requestData: AIKnowledgeHealthProps) {
  const {
    requestBody: {
      body: { baseId, repair },
    },
  } = requestData;

  if (typeof baseId !== 'number' || !Number.isFinite(baseId)) {
    throw createError('INVALID_INPUT', '参数缺失: baseId', { statusCode: 400 });
  }

  const health = await knowledgeIndexReconcileService.inspectBase(baseId);
  if (!repair) {
    return { health };
  }

  const repairResult = await knowledgeIndexReconcileService.repairBase(
    baseId,
    health,
  );
  return { health, repair: repairResult };
}
