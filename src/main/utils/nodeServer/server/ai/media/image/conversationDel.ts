import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/image';

export type AIMediaImageConversationDelRequest = {
  id: number;
};

type AIMediaImageConversationDelProps = LogicFuncProps<
  string,
  AIMediaImageConversationDelRequest
>;

// 删除图片媒体模块：会话（同时清理会话下的消息与任务）
export default async function (requestData: AIMediaImageConversationDelProps) {
  const {
    requestBody: { body },
  } = requestData;

  await store.deleteConversation(body.id);
  return 'success';
}
