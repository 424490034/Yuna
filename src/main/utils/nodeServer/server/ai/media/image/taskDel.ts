import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/image';

export type AIMediaImageTaskDelRequest = {
  id: number;
};

type AIMediaImageTaskDelProps = LogicFuncProps<string, AIMediaImageTaskDelRequest>;

// 删除图片媒体模块：单条任务记录
export default async function (requestData: AIMediaImageTaskDelProps) {
  const {
    requestBody: { body },
  } = requestData;

  await store.deleteTask(body.id);
  return 'success';
}
