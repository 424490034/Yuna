import { KnexQueryReturn } from '../../../../../sqlite3/knex';
import type { LogicFuncProps } from '../../../../router';
import type { AIMediaConversationModel } from '../../../../types/ai/media';
import * as store from '../../../../store/ai/media/music';

export type AIMediaMusicConversationListRequest = {
  page?: number;
  pageSize?: number;
};

type AIMediaMusicConversationListProps = LogicFuncProps<
  KnexQueryReturn<AIMediaConversationModel>,
  AIMediaMusicConversationListRequest
>;

// 获取音乐媒体模块：会话列表（分页）
export default async function (requestData: AIMediaMusicConversationListProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { page = 1, pageSize = 20 } = body;
  return await store.getConversationList(page, pageSize);
}
