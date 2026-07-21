// info URL/笔记知识项添加 API handler
// info 通过 KnowledgeWorkflowService 编排执行，包含原子性保障
import { LogicFuncProps } from '../../../router';
import { knowledgeWorkflowService } from '../../../../ai/tools/repository/KnowledgeWorkflowService';
import type { AIKnowledgeItem } from '../../../types/ai/knowledgeType';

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

  const result = await knowledgeWorkflowService.addItems({
    baseId,
    source,
    name,
    url,
    noteContent,
  });

  if (!result.success) {
    throw new Error(result.error);
  }

  return result.data;
}
