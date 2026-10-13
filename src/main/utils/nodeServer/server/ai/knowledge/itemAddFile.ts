// info 文件导入知识项 API handler
// info 接收本地文件路径，由工作流服务复制到 source 目录并建项入队索引
import { LogicFuncProps } from '../../../router';
import { knowledgeWorkflowService } from '../../../../ai/tools/repository/KnowledgeWorkflowService';
import type { AIKnowledgeItem } from '../../../types/ai/knowledgeType';
import { createError } from '../../../../ai/errors/errors';

// info 文件导入请求参数
type AIKnowledgeItemAddFileRequest = {
  baseId: number;
  name: string;
  // info 拖拽文件的绝对路径（Electron 渲染进程 File.path）
  filePath: string;
};

type AIKnowledgeItemAddFileProps = LogicFuncProps<
  AIKnowledgeItem,
  AIKnowledgeItemAddFileRequest
>;

// info 导入本地文件为知识项
// info 通过工作流服务编排：校验 → 复制到 source 目录 → 知识项记录创建 → 任务入队
export default async function (requestData: AIKnowledgeItemAddFileProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { baseId, name, filePath } = body;

  // info 参数校验：baseId 必填数字
  if (typeof baseId !== 'number' || !Number.isFinite(baseId)) {
    throw createError('INVALID_INPUT', '参数缺失: baseId', { statusCode: 400 });
  }

  // info 参数校验：name 必填
  if (!name || typeof name !== 'string') {
    throw createError('INVALID_INPUT', '参数缺失: name', { statusCode: 400 });
  }

  // info 参数校验：filePath 必填
  if (!filePath || typeof filePath !== 'string') {
    throw createError('INVALID_INPUT', '参数缺失: filePath', { statusCode: 400 });
  }

  const result = await knowledgeWorkflowService.addFile({
    baseId,
    name,
    filePath,
  });

  // info 业务失败：返回结构化错误（400），避免退化为 500 服务异常
  if (!result.success) {
    throw createError('INVALID_INPUT', result.error ?? '文件导入失败', {
      statusCode: 400,
    });
  }

  return result.data;
}
