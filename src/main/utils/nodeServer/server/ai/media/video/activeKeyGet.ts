import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/video';

export type AIMediaVideoActiveKeyGetRequest = Record<string, never>;

type AIMediaVideoActiveKeyGetProps = LogicFuncProps<
  string | undefined,
  AIMediaVideoActiveKeyGetRequest
>;

// 获取视频媒体模块：当前激活的会话 key
export default async function (requestData: AIMediaVideoActiveKeyGetProps) {
  const {
    requestBody: { body },
  } = requestData;

  void body;
  return await store.getActiveConversationKey();
}
