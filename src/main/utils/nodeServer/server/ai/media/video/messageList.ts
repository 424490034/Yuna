import type { LogicFuncProps } from '../../../../router';
import type { AIMediaMessageModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/video';

export type AIMediaVideoMessageListRequest = {
  main_id: number;
  page?: number;
  pageSize?: number;
};

type AIMediaVideoMessageListProps = LogicFuncProps<
  AIMediaMessageModel[],
  AIMediaVideoMessageListRequest
>;

// 获取视频媒体模块：会话消息列表
export default async function (requestData: AIMediaVideoMessageListProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.getMessagesByConversationId(
    body.main_id,
    body.page,
    body.pageSize,
  );
}
