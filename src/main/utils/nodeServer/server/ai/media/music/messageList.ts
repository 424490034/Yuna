import type { LogicFuncProps } from '../../../../router';
import type { AIMediaMessageModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/music';

export type AIMediaMusicMessageListRequest = {
  main_id: number;
  page?: number;
  pageSize?: number;
};

type AIMediaMusicMessageListProps = LogicFuncProps<
  AIMediaMessageModel[],
  AIMediaMusicMessageListRequest
>;

// 获取音乐媒体模块：会话消息列表
export default async function (requestData: AIMediaMusicMessageListProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.getMessagesByConversationId(
    body.main_id,
    body.page,
    body.pageSize,
  );
}
