import type { LogicFuncProps } from '../../../../router';
import type { AIMediaMessageModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/music';

export type AIMediaMusicMessageCreateRequest = store.AIMediaMusicMessageCreate;

type AIMediaMusicMessageCreateProps = LogicFuncProps<
  AIMediaMessageModel,
  AIMediaMusicMessageCreateRequest
>;

// 创建音乐媒体模块：会话消息
export default async function (requestData: AIMediaMusicMessageCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.createMessage(body);
}
