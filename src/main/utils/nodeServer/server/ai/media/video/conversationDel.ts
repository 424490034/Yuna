import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/video';

export type AIMediaVideoConversationDelRequest = {
  id: number;
};

type AIMediaVideoConversationDelProps = LogicFuncProps<
  string,
  AIMediaVideoConversationDelRequest
>;

// 删除视频媒体模块：会话（同时清理会话下的消息与任务）
export default async function (requestData: AIMediaVideoConversationDelProps) {
  const {
    requestBody: { body },
  } = requestData;

  await store.deleteConversation(body.id);
  return 'success';
}
