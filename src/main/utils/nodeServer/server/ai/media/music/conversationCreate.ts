import type { LogicFuncProps } from '../../../../router';
import type { AIMediaConversationModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/music';

export type AIMediaMusicConversationCreateRequest =
  store.AIMediaMusicConversationCreate;

type AIMediaMusicConversationCreateProps = LogicFuncProps<
  AIMediaConversationModel,
  AIMediaMusicConversationCreateRequest
>;

// 创建音乐媒体模块：会话（仅创建会话，不自动创建默认消息）
export default async function (requestData: AIMediaMusicConversationCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.createConversation(body);
}
