import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/music';

export type AIMediaMusicConversationDelRequest = {
  id: number;
};

type AIMediaMusicConversationDelProps = LogicFuncProps<
  string,
  AIMediaMusicConversationDelRequest
>;

// 删除音乐媒体模块：会话（同时清理会话下的消息与任务）
export default async function (requestData: AIMediaMusicConversationDelProps) {
  const {
    requestBody: { body },
  } = requestData;

  await store.deleteConversation(body.id);
  return 'success';
}
