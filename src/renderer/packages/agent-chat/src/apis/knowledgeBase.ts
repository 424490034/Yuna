// info 知识库基础管理 API（nodeServer POST 通道）
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type {
  KnowledgeBaseModel,
  KnowledgeEditRequest,
  KnowledgeGroup,
  KnowledgeHealthResponse,
  KnowledgeListRequest,
  KnowledgeListResult,
  KnowledgeSaveRequest,
  KnowledgeSearchResultItem,
} from './knowledgeTypes';

export type {
  KnowledgeBaseModel,
  KnowledgeEditRequest,
  KnowledgeGroup,
  KnowledgeHealthResponse,
  KnowledgeListResult,
  KnowledgeSaveRequest,
  KnowledgeSearchResultItem,
} from './knowledgeTypes';

/** 知识库列表项（composer 选择器最小字段） */
export interface KnowledgeBaseSummary {
  id: number;
  name: string;
  description?: string | null;
  status?: string;
  documentCount?: number;
}

/** 拉取知识库列表（手动触发） */
export const useKnowledgeBaseList = () =>
  useRequest<KnowledgeListResult, Pick<KnowledgeListRequest, 'page' | 'pageSize'>>(
    {
      url: NodeIPCServerUrl.AIKnowledgeList,
      method: 'post',
      data: { page: 1, pageSize: 200 },
    },
    { manual: true },
  );

/** 知识库列表（面板分页/搜索） */
export const useKnowledgeBaseListPage = () =>
  useRequest<KnowledgeListResult, KnowledgeListRequest>(
    { url: NodeIPCServerUrl.AIKnowledgeList, method: 'post' },
    { manual: true },
  );

/** 知识库详情 */
export const useKnowledgeBaseDetail = () =>
  useRequest<KnowledgeBaseModel, { id: number }>(
    { url: NodeIPCServerUrl.AIKnowledgeDetail, method: 'post' },
    { manual: true },
  );

/** 创建知识库 */
export const useKnowledgeBaseCreate = () =>
  useRequest<KnowledgeBaseModel, KnowledgeSaveRequest>(
    { url: NodeIPCServerUrl.AIKnowledgeCreate, method: 'post' },
    { manual: true },
  );

/** 编辑知识库 */
export const useKnowledgeBaseEdit = () =>
  useRequest<void, KnowledgeEditRequest>(
    { url: NodeIPCServerUrl.AIKnowledgeEdit, method: 'post' },
    { manual: true },
  );

/** 删除知识库 */
export const useKnowledgeBaseDelete = () =>
  useRequest<void, { id: number }>(
    { url: NodeIPCServerUrl.AIKnowledgeDel, method: 'post' },
    { manual: true },
  );

/** 恢复/重建知识库 */
export const useKnowledgeBaseRestore = () =>
  useRequest<KnowledgeBaseModel, { sourceBaseId: number; name?: string }>(
    { url: NodeIPCServerUrl.AIKnowledgeRestore, method: 'post' },
    { manual: true },
  );

/** 分组列表 */
export const useKnowledgeGroupList = () =>
  useRequest<KnowledgeGroup[], void>(
    { url: NodeIPCServerUrl.AIKnowledgeGroupList, method: 'post' },
    { manual: true },
  );

/** 创建分组 */
export const useKnowledgeGroupCreate = () =>
  useRequest<KnowledgeGroup, { name: string }>(
    { url: NodeIPCServerUrl.AIKnowledgeGroupCreate, method: 'post' },
    { manual: true },
  );

/** 重命名分组 */
export const useKnowledgeGroupRename = () =>
  useRequest<void, { id: string; name: string }>(
    { url: NodeIPCServerUrl.AIKnowledgeGroupRename, method: 'post' },
    { manual: true },
  );

/** 删除分组 */
export const useKnowledgeGroupDelete = () =>
  useRequest<void, { id: string }>(
    { url: NodeIPCServerUrl.AIKnowledgeGroupDelete, method: 'post' },
    { manual: true },
  );

/** 知识库召回搜索 */
export const useKnowledgeSearch = () =>
  useRequest<
    KnowledgeSearchResultItem[],
    { query: string; knowledgeBaseId: number; queryVector?: number[]; topK?: number }
  >(
    { url: NodeIPCServerUrl.AIKnowledgeSearch, method: 'post' },
    { manual: true },
  );

/** 索引健康检查/修复 */
export const useKnowledgeHealth = () =>
  useRequest<KnowledgeHealthResponse, { baseId: number; repair?: boolean }>(
    { url: NodeIPCServerUrl.AIKnowledgeHealth, method: 'post' },
    { manual: true },
  );

/** 知识项列表项（composer @ 菜单最小字段） */
export interface KnowledgeItemSummary {
  id: string;
  baseId: number;
  name: string;
  path?: string;
  type?: string;
  chunkCount?: number;
}

/** 知识项分页响应（nodeServer 直接返回分页对象本体） */
export interface KnowledgeItemSearchResult {
  list: KnowledgeItemSummary[];
  total: number;
  page: number;
  pageSize: number;
}

/** 按关键词分页搜索知识项（手动触发） */
export const useKnowledgeItemSearch = () =>
  useRequest<
    KnowledgeItemSearchResult,
    { baseId: number; keyword?: string; page: number; pageSize: number }
  >(
    {
      url: NodeIPCServerUrl.AIKnowledgeItemSearch,
      method: 'post',
      data: { baseId: 0, page: 1, pageSize: 50 },
    },
    { manual: true },
  );
