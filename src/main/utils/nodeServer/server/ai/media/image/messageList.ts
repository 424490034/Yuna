import type { LogicFuncProps } from '../../../../router';
import type { AIMediaMessageModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/image';

export type AIMediaImageMessageListRequest = {
  main_id: number;
  page?: number;
  pageSize?: number;
};

type AIMediaImageMessageListProps = LogicFuncProps<
  AIMediaMessageModel[],
  AIMediaImageMessageListRequest
>;

// 获取图片媒体模块：会话消息列表
export default async function (requestData: AIMediaImageMessageListProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.getMessagesByConversationId(
    body.main_id,
    body.page,
    body.pageSize,
  );
}
