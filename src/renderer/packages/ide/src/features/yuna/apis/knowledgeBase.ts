// info 知识库只读查询 API hooks（nodeServer POST 通道）
// info IDE composer 知识库选择器仅需列表维度数据，写操作（增删/索引）不在 IDE 暴露
import { useRequest } from '../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../consts/request';

/** 知识库列表项（形状与后端知识库列表响应一致，仅取选择器所需字段） */
export interface KnowledgeBaseSummary {
  id: number;
  name: string;
  description?: string | null;
  status?: string;
  documentCount?: number;
}

/**
 * 知识库分页响应
 *
 * nodeServer 知识库列表 handler 直接返回分页对象（`{ total, list, page, pageSize }`），
 * 无额外 data 包裹层；总数同时在 `x-pagination-total` 响应头。
 */
export interface KnowledgeBaseListResult {
  list: KnowledgeBaseSummary[];
  total: number;
}

/** 知识项列表项（形状与后端搜索响应一致，仅取选择器所需字段） */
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

/** 拉取知识库列表（手动触发：composer + 菜单展开时才请求，避免常驻轮询） */
export const useKnowledgeBaseList = () =>
  useRequest<KnowledgeBaseListResult, { page: number; pageSize: number }>(
    {
      url: NodeIPCServerUrl.AIKnowledgeList,
      method: 'post',
      data: { page: 1, pageSize: 200 },
    },
    { manual: true },
  );

/** 按关键词分页搜索知识项（手动触发：@ 菜单进入文档列表时请求） */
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
