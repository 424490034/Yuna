import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

import type { AIKnowledgeCreateRequest } from '../../../../main/utils/nodeServer/server/ai/knowledge/create';
import type { AIKnowledgeEditRequest } from '../../../../main/utils/nodeServer/server/ai/knowledge/edit';
import type { AIKnowledgeModel } from '../../../../main/utils/nodeServer/types/ai/knowledgeType';
import type { AIKnowledgeItem, AIKnowledgeChunk } from '../../../../main/utils/nodeServer/types/ai/knowledgeType';
import { usePageRequest } from '../../hooks/usePageRequest';
import { KnexQueryReturn } from '../../../../main/utils/sqlite3/knex';
import type { AIKnowledgeItemStats } from '../../../../main/utils/nodeServer/server/ai/knowledge/itemStats';

export type {
  AIKnowledgeCreateRequest,
  AIKnowledgeEditRequest,
  AIKnowledgeModel,
  AIKnowledgeItem,
  AIKnowledgeChunk,
};

export type AIKnowledgeListRequest = {
  page: number;
  pageSize: number;
  name?: string;
};

export type AIKnowledgeDelRequest = { id: number };

export const useAIKnowledgeCreate = (initConfig: AIKnowledgeCreateRequest) =>
  useRequest<AIKnowledgeModel, AIKnowledgeCreateRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeCreate,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

export const useAIKnowledgeList = (initConfig?: AIKnowledgeListRequest) =>
  usePageRequest<KnexQueryReturn<AIKnowledgeModel>, AIKnowledgeListRequest>({
    url: NodeIPCServerUrl.AIKnowledgeList,
    method: 'post',
    data: initConfig || {
      page: 1,
      pageSize: 20,
    },
  });

// 获取知识库详情
export const useAIKnowledgeDetail = (id: number) =>
  useRequest<AIKnowledgeModel, { id: number }>(
    {
      url: NodeIPCServerUrl.AIKnowledgeDetail,
      method: 'post',
      data: { id },
    },
    {
      manual: true,
    },
  );

// 更新知识库
export const useAIKnowledgeEdit = (initConfig: AIKnowledgeEditRequest) =>
  useRequest<void, AIKnowledgeEditRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeEdit,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

export const useAIKnowledgeDel = (initConfig: AIKnowledgeDelRequest) =>
  useRequest<void, AIKnowledgeDelRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeDel,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// info 知识项列表（分页）
export type AIKnowledgeItemListRequest = {
  baseId: number;
  page?: number;
  pageSize?: number;
};

export const useAIKnowledgeItemList = (initConfig?: AIKnowledgeItemListRequest) =>
  usePageRequest<
    KnexQueryReturn<AIKnowledgeItem>,
    AIKnowledgeItemListRequest
  >({
    url: NodeIPCServerUrl.AIKnowledgeItemList,
    method: 'post',
    data: initConfig || { baseId: 0, page: 1, pageSize: 20 },
  });

// info 知识块列表
export const useAIKnowledgeChunkList = () =>
  useRequest<AIKnowledgeChunk[], { itemId: string }>(
    {
      url: NodeIPCServerUrl.AIKnowledgeChunkList,
      method: 'post',
    },
    { manual: true },
  );

// info 重新索引
export const useAIKnowledgeReindex = () =>
  useRequest<void, { baseId: number }>(
    {
      url: NodeIPCServerUrl.AIKnowledgeReindex,
      method: 'post',
    },
    { manual: true },
  );

// info 知识项统计
export const useAIKnowledgeItemStats = (baseId: number) =>
  useRequest<AIKnowledgeItemStats, { baseId: number }>(
    {
      url: NodeIPCServerUrl.AIKnowledgeItemStats,
      method: 'post',
      data: { baseId },
    },
    { manual: true },
  );
