import type { LogicFuncProps } from '../../../../router';
import type { AIMediaTaskModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/music';

export type AIMediaMusicTaskCreateRequest = store.AIMediaMusicTaskCreate;

type AIMediaMusicTaskCreateProps = LogicFuncProps<
  AIMediaTaskModel,
  AIMediaMusicTaskCreateRequest
>;

// 创建音乐媒体模块：任务记录
export default async function (requestData: AIMediaMusicTaskCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.createTask(body);
}
