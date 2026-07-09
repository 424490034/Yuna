import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/video';

export type AIMediaVideoConversationEditRequest = store.AIMediaVideoConversationUpdate & {
  id: number;
};

type AIMediaVideoConversationEditProps = LogicFuncProps<
  string,
  AIMediaVideoConversationEditRequest
>;

// 编辑视频媒体模块：会话信息
export default async function (requestData: AIMediaVideoConversationEditProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { id, ...rest } = body;
  await store.updateConversation(id, rest);
  return 'success';
}
