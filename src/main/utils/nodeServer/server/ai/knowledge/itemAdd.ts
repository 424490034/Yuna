// info URL/笔记知识项添加 API handler
// info 通过 KnowledgeWorkflowService 编排执行，包含原子性保障
import { LogicFuncProps } from '../../../router';
import { knowledgeWorkflowService } from '../../../../ai/tools/repository/KnowledgeWorkflowService';
import type { AIKnowledgeItem } from '../../../types/ai/knowledgeType';
import { createError } from '../../../../ai/errors/errors';

// info 添加知识项请求参数
type AIKnowledgeItemAddRequest = {
  baseId: number;
  source: 'url' | 'note';
  name: string;
  // info URL 内容（source 为 url 时）
  url?: string;
  // info 笔记内容（source 为 note 时）
  noteContent?: string;
};

type AIKnowledgeItemAddProps = LogicFuncProps<
  AIKnowledgeItem,
  AIKnowledgeItemAddRequest
>;

// info 添加 URL/笔记知识项
// info 通过工作流服务编排：快照创建 → 知识项记录创建 → 任务入队
export default async function (requestData: AIKnowledgeItemAddProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { baseId, source, name, url, noteContent } = body;

  // info 参数校验：baseId 必填数字（严格类型校验，拦截空串/null 穿透为 0）
  if (typeof baseId !== 'number' || !Number.isFinite(baseId)) {
    throw createError('INVALID_INPUT', '参数缺失: baseId', { statusCode: 400 });
  }

  // info 参数校验：source 仅支持 url / note
  if (source !== 'url' && source !== 'note') {
    throw createError('INVALID_INPUT', `不支持的知识项来源: ${source}`, { statusCode: 400 });
  }

  // info 参数校验：name 必填
  if (!name || typeof name !== 'string') {
    throw createError('INVALID_INPUT', '参数缺失: name', { statusCode: 400 });
  }

  const result = await knowledgeWorkflowService.addItems({
    baseId,
    source,
    name,
    url,
    noteContent,
  });

  // info 业务失败：返回结构化错误（400），避免退化为 500 服务异常
  if (!result.success) {
    throw createError('INVALID_INPUT', result.error ?? '知识项创建失败', {
      statusCode: 400,
    });
  }

  return result.data;
}
