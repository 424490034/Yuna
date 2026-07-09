import type { LogicFuncProps } from '../../../../router';
import type { AIMediaTaskModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/music';

export type AIMediaMusicTaskListRequest = {
  main_id: number;
};

type AIMediaMusicTaskListProps = LogicFuncProps<
  AIMediaTaskModel[],
  AIMediaMusicTaskListRequest
>;

// 获取音乐媒体模块：会话任务列表
export default async function (requestData: AIMediaMusicTaskListProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.getTasksByConversationId(body.main_id);
}
