import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/video';

export type AIMediaVideoActiveKeySetRequest = {
  activeKey: string;
};

type AIMediaVideoActiveKeySetProps = LogicFuncProps<
  string,
  AIMediaVideoActiveKeySetRequest
>;

// 设置视频媒体模块：当前激活的会话 key
export default async function (requestData: AIMediaVideoActiveKeySetProps) {
  const {
    requestBody: { body },
  } = requestData;

  await store.setActiveConversationKey(body.activeKey);
  return 'success';
}
