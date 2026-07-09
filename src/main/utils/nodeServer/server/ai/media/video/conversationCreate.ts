import type { LogicFuncProps } from '../../../../router';
import type { AIMediaConversationModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/video';

export type AIMediaVideoConversationCreateRequest =
  store.AIMediaVideoConversationCreate;

type AIMediaVideoConversationCreateProps = LogicFuncProps<
  AIMediaConversationModel,
  AIMediaVideoConversationCreateRequest
>;

// 创建视频媒体模块：会话（仅创建会话，不自动创建默认消息）
export default async function (requestData: AIMediaVideoConversationCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.createConversation(body);
}
