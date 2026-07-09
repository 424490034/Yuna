import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/video';

export type AIMediaVideoTaskDelRequest = {
  id: number;
};

type AIMediaVideoTaskDelProps = LogicFuncProps<string, AIMediaVideoTaskDelRequest>;

// 删除视频媒体模块：单条任务记录
export default async function (requestData: AIMediaVideoTaskDelProps) {
  const {
    requestBody: { body },
  } = requestData;

  await store.deleteTask(body.id);
  return 'success';
}
