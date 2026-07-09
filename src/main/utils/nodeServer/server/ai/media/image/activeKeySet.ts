import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/image';

export type AIMediaImageActiveKeySetRequest = {
  activeKey: string;
};

type AIMediaImageActiveKeySetProps = LogicFuncProps<
  string,
  AIMediaImageActiveKeySetRequest
>;

// 设置图片媒体模块：当前激活的会话 key
export default async function (requestData: AIMediaImageActiveKeySetProps) {
  const {
    requestBody: { body },
  } = requestData;

  await store.setActiveConversationKey(body.activeKey);
  return 'success';
}
