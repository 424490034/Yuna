import { KnexQueryReturn } from '../../../../../sqlite3/knex';
import type { LogicFuncProps } from '../../../../router';
import type { AIMediaConversationModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/video';

export type AIMediaVideoConversationListRequest = {
  page?: number;
  pageSize?: number;
};

type AIMediaVideoConversationListProps = LogicFuncProps<
  KnexQueryReturn<AIMediaConversationModel>,
  AIMediaVideoConversationListRequest
>;

// 获取视频媒体模块：会话列表（分页）
export default async function (requestData: AIMediaVideoConversationListProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { page = 1, pageSize = 20 } = body;
  return await store.getConversationList(page, pageSize);
}
