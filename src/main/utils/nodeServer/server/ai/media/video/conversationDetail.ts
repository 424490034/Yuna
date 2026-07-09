import type { LogicFuncProps } from '../../../../router';
import type { AIMediaConversationModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/video';

export type AIMediaVideoConversationDetailRequest = {
  id: number;
};

type AIMediaVideoConversationDetailProps = LogicFuncProps<
  AIMediaConversationModel | undefined,
  AIMediaVideoConversationDetailRequest
>;

// 获取视频媒体模块：会话详情
export default async function (requestData: AIMediaVideoConversationDetailProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await store.getConversationDetail(body.id);
}
