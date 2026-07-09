import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/music';

export type AIMediaMusicActiveKeyGetRequest = Record<string, never>;

type AIMediaMusicActiveKeyGetProps = LogicFuncProps<
  string | undefined,
  AIMediaMusicActiveKeyGetRequest
>;

// 获取音乐媒体模块：当前激活的会话 key
export default async function (requestData: AIMediaMusicActiveKeyGetProps) {
  const {
    requestBody: { body },
  } = requestData;

  void body;
  return await store.getActiveConversationKey();
}
