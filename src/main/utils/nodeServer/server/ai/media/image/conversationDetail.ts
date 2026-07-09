import type { LogicFuncProps } from '../../../../router';
import type { AIMediaConversationModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/image';

export type AIMediaImageConversationDetailRequest = {
  id: number;
};

type AIMediaImageConversationDetailProps = LogicFuncProps<
  AIMediaConversationModel | undefined,
  AIMediaImageConversationDetailRequest
>;

// 获取图片媒体模块：会话详情
export default async function (
  requestData: AIMediaImageConversationDetailProps,
) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.getConversationDetail(body.id);
}
