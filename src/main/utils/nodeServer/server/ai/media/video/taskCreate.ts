import type { LogicFuncProps } from '../../../../router';
import type { AIMediaTaskModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/video';

export type AIMediaVideoTaskCreateRequest = store.AIMediaVideoTaskCreate;

type AIMediaVideoTaskCreateProps = LogicFuncProps<
  AIMediaTaskModel,
  AIMediaVideoTaskCreateRequest
>;

// 创建视频媒体模块：任务记录
export default async function (requestData: AIMediaVideoTaskCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.createTask(body);
}
