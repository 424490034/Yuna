/**
 * Model API Hooks
 * 基于 useRequest 封装的模型目录相关请求 hooks
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';
import type { ModelCatalogItem } from '../stores/chat/types';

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
