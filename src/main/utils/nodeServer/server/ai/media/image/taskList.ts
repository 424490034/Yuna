import type { LogicFuncProps } from '../../../../router';
import type { AIMediaTaskModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/image';

export type AIMediaImageTaskListRequest = {
  main_id: number;
};

type AIMediaImageTaskListProps = LogicFuncProps<
  AIMediaTaskModel[],
  AIMediaImageTaskListRequest
>;

// 获取图片媒体模块：会话任务列表
export default async function (requestData: AIMediaImageTaskListProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.getTasksByConversationId(body.main_id);
}
