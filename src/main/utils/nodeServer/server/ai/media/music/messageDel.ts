import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/music';

export type AIMediaMusicMessageDelRequest = {
  id: number;
};

type AIMediaMusicMessageDelProps = LogicFuncProps<
  string,
  AIMediaMusicMessageDelRequest
>;

// 删除音乐媒体模块：单条消息
export default async function (requestData: AIMediaMusicMessageDelProps) {
  const {
    requestBody: { body },
  } = requestData;

  await store.deleteMessage(body.id);
  return 'success';
}
