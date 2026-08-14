/**
 * Model API Hooks
 * 基于 useRequest 封装的模型目录相关请求 hooks
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/* 模型目录项 */
export interface ModelCatalogItem {
  /* 模型 ID */
  id: string;
  /* 模型显示名称 */
  name?: string;
  /* 提供商 */
  provider?: string;
  /* 上下文窗口大小 */
  contextWindow?: number;
  /* 是否支持推理 */
  supportsReasoning?: boolean;
  /* 是否支持图片 */
  supportsImage?: boolean;
  /* 是否支持文档 */
  supportsDocument?: boolean;
  /* 输入价格（每百万 token） */
  inputPrice?: number;
  /* 输出价格（每百万 token） */
  outputPrice?: number;
  /* 模型类型（text/embedding/rerank/image 等，网关透传） */
  type?: string;
}

/* 模型列表参数 */
interface ModelsListParams {
  /* 提供商过滤 */
  provider?: string;
}

/* 模型列表响应 */
interface ModelsListResponse {
  /* 模型列表 */
  result?: ModelCatalogItem[];
  /* 错误信息 */
  error?: string;
}

/* 模型目录参数 */
interface ModelsCatalogParams {
  /* 提供商过滤 */
  provider?: string;
}

/* 模型目录响应 */
interface ModelsCatalogResponse {
  /* 模型目录列表 */
  result?: ModelCatalogItem[];
  /* 错误信息 */
  error?: string;
}

export type {
  ModelsListParams,
  ModelsListResponse,
  ModelsCatalogParams,
  ModelsCatalogResponse,
};

/* 获取模型列表（手动触发） */
export const useModelsList = () =>
  useRequest<ModelsListResponse, ModelsListParams>({
    url: NodeIPCServerUrl.OpenClawModelsList,
    method: 'post',
  }, { manual: true });

/* 获取模型目录（手动触发） */
export const useModelsCatalog = () =>
  useRequest<ModelsCatalogResponse, ModelsCatalogParams>({
    url: NodeIPCServerUrl.OpenClawModelsCatalog,
    method: 'post',
  }, { manual: true });
