import type { LogicFuncProps } from '../../../../router';
import type { AIMediaTaskModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/image';

export type AIMediaImageTaskCreateRequest = store.AIMediaImageTaskCreate;

type AIMediaImageTaskCreateProps = LogicFuncProps<
  AIMediaTaskModel,
  AIMediaImageTaskCreateRequest
>;

// 创建图片媒体模块：任务记录
export default async function (requestData: AIMediaImageTaskCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.createTask(body);
}
