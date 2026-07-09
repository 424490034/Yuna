import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/video';

export type AIMediaVideoMessageDelRequest = {
  id: number;
};

type AIMediaVideoMessageDelProps = LogicFuncProps<
  string,
  AIMediaVideoMessageDelRequest
>;

// 删除视频媒体模块：单条消息
export default async function (requestData: AIMediaVideoMessageDelProps) {
  const {
    requestBody: { body },
  } = requestData;

  await store.deleteMessage(body.id);
  return 'success';
}
