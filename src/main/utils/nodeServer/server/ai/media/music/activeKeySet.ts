import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/music';

export type AIMediaMusicActiveKeySetRequest = {
  activeKey: string;
};

type AIMediaMusicActiveKeySetProps = LogicFuncProps<
  string,
  AIMediaMusicActiveKeySetRequest
>;

// 设置音乐媒体模块：当前激活的会话 key
export default async function (requestData: AIMediaMusicActiveKeySetProps) {
  const {
    requestBody: { body },
  } = requestData;

  await store.setActiveConversationKey(body.activeKey);
  return 'success';
}
