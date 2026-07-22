// info 获取单个知识项的嵌入进度
// info 根据 baseId 和 itemId 查询当前任务的实时进度
import { LogicFuncProps } from '../../../router';
import { jobManager } from '../../../../ai/tools/repository/JobManager';

type AIKnowledgeItemProgressProps = LogicFuncProps<
  void,
  { baseId: number; itemId: string }
>;

// info 获取指定知识项的嵌入进度
export default async function (requestData: AIKnowledgeItemProgressProps) {
  const {
    requestBody: {
      body: { baseId, itemId },
    },
  } = requestData;

  // info 获取该知识库下所有任务进度
  const baseProgress = jobManager.getBaseProgress(baseId);

  // info 查找匹配 itemId 的进度
  const itemProgress = baseProgress.find((p) => p.itemId === itemId) || null;

  return { code: 200, data: itemProgress };
}