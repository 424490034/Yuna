import type { LogicFuncProps } from '../../../../router';
import type { AIMediaConversationModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/image';

export type AIMediaImageConversationCreateRequest =
  store.AIMediaImageConversationCreate;

type AIMediaImageConversationCreateProps = LogicFuncProps<
  AIMediaConversationModel,
  AIMediaImageConversationCreateRequest
>;

// 创建图片媒体模块：会话（仅创建会话，不自动创建默认消息）
export default async function (requestData: AIMediaImageConversationCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.createConversation(body);
}
