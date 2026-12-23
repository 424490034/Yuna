// info 模型目录 API hooks（网关模型目录透传，模型选择与元数据写入使用）
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import type { ModelCatalogItem } from '../types/codeCli';

// info 模型目录参数
export interface ModelsCatalogParams {
  // info 提供商过滤
  provider?: string;
}

// info 模型目录响应（nodeServer 信封 result 字段承载目录列表）
export interface ModelsCatalogResponse {
  // info 模型目录列表
  result?: ModelCatalogItem[];
  // info 错误信息
  error?: string;
}

/** 获取模型目录（手动触发） */
export const useModelsCatalog = () =>
  useRequest<ModelsCatalogResponse, ModelsCatalogParams>(
    {
      url: NodeIPCServerUrl.OpenClawModelsCatalog,
      method: 'post',
    },
    { manual: true },
  );
