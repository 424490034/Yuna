import type { LogicFuncProps } from '../../../../router';
import type { AIMediaConversationModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/music';

export type AIMediaMusicConversationDetailRequest = {
  id: number;
};

type AIMediaMusicConversationDetailProps = LogicFuncProps<
  AIMediaConversationModel | undefined,
  AIMediaMusicConversationDetailRequest
>;

// 获取音乐媒体模块：会话详情
export default async function (requestData: AIMediaMusicConversationDetailProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.getConversationDetail(body.id);
}
