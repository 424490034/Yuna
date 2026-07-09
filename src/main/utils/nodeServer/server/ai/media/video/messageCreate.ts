import type { LogicFuncProps } from '../../../../router';
import type { AIMediaMessageModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/video';

export type AIMediaVideoMessageCreateRequest = store.AIMediaVideoMessageCreate;

type AIMediaVideoMessageCreateProps = LogicFuncProps<
  AIMediaMessageModel,
  AIMediaVideoMessageCreateRequest
>;

// 创建视频媒体模块：会话消息
export default async function (requestData: AIMediaVideoMessageCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.createMessage(body);
}
