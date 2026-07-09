import { KnexQueryReturn } from '../../../../../sqlite3/knex';
import type { LogicFuncProps } from '../../../../router';
import type { AIMediaConversationModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/image';

export type AIMediaImageConversationListRequest = {
  page?: number;
  pageSize?: number;
};

type AIMediaImageConversationListProps = LogicFuncProps<
  KnexQueryReturn<AIMediaConversationModel>,
  AIMediaImageConversationListRequest
>;

// 获取图片媒体模块：会话列表（分页）
export default async function (requestData: AIMediaImageConversationListProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { page = 1, pageSize = 20 } = body;
  return await store.getConversationList(page, pageSize);
}
