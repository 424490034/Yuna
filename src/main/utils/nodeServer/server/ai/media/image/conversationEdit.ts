import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/image';

export type AIMediaImageConversationEditRequest = store.AIMediaImageConversationUpdate & {
  id: number;
};

type AIMediaImageConversationEditProps = LogicFuncProps<
  string,
  AIMediaImageConversationEditRequest
>;

// 编辑图片媒体模块：会话信息
export default async function (requestData: AIMediaImageConversationEditProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { id, ...rest } = body;
  await store.updateConversation(id, rest);
  return 'success';
}
