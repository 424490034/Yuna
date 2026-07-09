/**
 * 模型列表处理器
 * 通过 Gateway RPC 代理 models.list 请求
 * 获取可用模型列表
 */
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/* 模型目录项 */
interface ModelCatalogItem {
  /* 模型 ID */
  id: string;
  /* 模型显示名称 */
  name?: string;
  /* 提供商 */
  provider?: string;
  /* 上下文窗口大小 */
  contextWindow?: number;
}

/* 模型列表请求参数 */
interface ModelsListRequest {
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

/* 获取模型列表 */
export default async function ({ requestBody }: LogicFuncProps<ModelsListResponse, ModelsListRequest>) {
  const manager = getGatewayManager();
  if (!manager.isConnected()) return { result: [] };
  const result = await manager.rpc('models.list', requestBody.body, 8000);
  return { result: Array.isArray(result) ? result : [] };
}
