import type { LogicFuncProps } from '../../../../router';
import type { AIMediaMessageModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/image';

export type AIMediaImageMessageCreateRequest = store.AIMediaImageMessageCreate;

type AIMediaImageMessageCreateProps = LogicFuncProps<
  AIMediaMessageModel,
  AIMediaImageMessageCreateRequest
>;

// 创建图片媒体模块：会话消息
export default async function (requestData: AIMediaImageMessageCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.createMessage(body);
}
