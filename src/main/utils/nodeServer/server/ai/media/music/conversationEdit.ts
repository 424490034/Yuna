import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/music';

export type AIMediaMusicConversationEditRequest = store.AIMediaMusicConversationUpdate & {
  id: number;
};

type AIMediaMusicConversationEditProps = LogicFuncProps<
  string,
  AIMediaMusicConversationEditRequest
>;

// 编辑音乐媒体模块：会话信息
export default async function (requestData: AIMediaMusicConversationEditProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { id, ...rest } = body;
  await store.updateConversation(id, rest);
  return 'success';
}
