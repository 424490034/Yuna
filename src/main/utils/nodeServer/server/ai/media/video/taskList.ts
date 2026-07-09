import type { LogicFuncProps } from '../../../../router';
import type { AIMediaTaskModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/video';

export type AIMediaVideoTaskListRequest = {
  main_id: number;
};

type AIMediaVideoTaskListProps = LogicFuncProps<
  AIMediaTaskModel[],
  AIMediaVideoTaskListRequest
>;

// 获取视频媒体模块：会话任务列表
export default async function (requestData: AIMediaVideoTaskListProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.getTasksByConversationId(body.main_id);
}
