import type { LogicFuncProps } from '../../../../router';
import * as store from '../../../../store/ai/media/image';

export type AIMediaImageMessageDelRequest = {
  id: number;
};

type AIMediaImageMessageDelProps = LogicFuncProps<
  string,
  AIMediaImageMessageDelRequest
>;

// 删除图片媒体模块：单条消息
export default async function (requestData: AIMediaImageMessageDelProps) {
  const {
    requestBody: { body },
  } = requestData;

  await store.deleteMessage(body.id);
  return 'success';
}
