import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/music';

export type AIMediaMusicTaskDelRequest = {
  id: number;
};

type AIMediaMusicTaskDelProps = LogicFuncProps<string, AIMediaMusicTaskDelRequest>;

// 删除音乐媒体模块：单条任务记录
export default async function (requestData: AIMediaMusicTaskDelProps) {
  const {
    requestBody: { body },
  } = requestData;

  await store.deleteTask(body.id);
  return 'success';
}
