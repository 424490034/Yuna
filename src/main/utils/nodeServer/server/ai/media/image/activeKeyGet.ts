import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/image';

export type AIMediaImageActiveKeyGetRequest = Record<string, never>;

type AIMediaImageActiveKeyGetProps = LogicFuncProps<
  string | undefined,
  AIMediaImageActiveKeyGetRequest
>;

// 获取图片媒体模块：当前激活的会话 key
export default async function (requestData: AIMediaImageActiveKeyGetProps) {
  const {
    requestBody: { body },
  } = requestData;

  void body;
  return await store.getActiveConversationKey();
}
