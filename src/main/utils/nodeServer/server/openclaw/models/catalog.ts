/**
 * 模型目录处理器
 * 通过 Gateway RPC 代理 models.catalog 请求
 * 获取模型目录（含能力信息）
 * 当 Gateway 不支持 models.catalog 时，回退到 models.list
 */
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/* 模型目录项 */
interface ModelCatalogItem {
  /* 模型 ID（格式：provider/model） */
  id: string;
  /* 模型显示名称 */
  name?: string;
  /* 提供商 */
  provider?: string;
  /* 上下文窗口大小 */
  contextWindow?: number;
  /* 模型类型（text/embedding/rerank/image 等，网关透传） */
  type?: string;
}

/* 将模型目录项的 id 规范化为 provider/model 格式 */
function normalizeModelId(item: Record<string, unknown>): ModelCatalogItem {
  const id = typeof item.id === 'string' ? item.id : '';
  const provider = typeof item.provider === 'string' ? item.provider : '';
  const name = typeof item.name === 'string' ? item.name : id;
  const contextWindow = typeof item.contextWindow === 'number' ? item.contextWindow : undefined;
  const type = typeof item.type === 'string' ? item.type : undefined;
  /* 如果 id 不包含 /，则组合为 provider/model 格式 */
  const normalizedId = id.includes('/') ? id : (provider && id ? `${provider}/${id}` : id);
  return { id: normalizedId, name, provider, contextWindow, type };
}

/* 将模型列表中的每个项规范化 id 格式 */
function normalizeCatalogItems(items: unknown[]): ModelCatalogItem[] {
  return items.map((item) => normalizeModelId(item as Record<string, unknown>));
}

/* 模型目录请求参数 */
interface ModelsCatalogRequest {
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

/* 获取模型目录 */
export default async function ({ requestBody }: LogicFuncProps<ModelsCatalogResponse, ModelsCatalogRequest>) {
  const manager = getGatewayManager();
  if (!manager.isConnected()) return { result: [] };

  /* 优先尝试 models.catalog，不支持时回退到 models.list */
  try {
    const result = await manager.rpc('models.catalog', requestBody.body, 8000);
    const items = Array.isArray(result) ? result : [];
    return { result: normalizeCatalogItems(items) };
  } catch (err) {
    const errorMsg = String(err);
    /* Gateway 不支持 models.catalog 方法时，回退到 models.list */
    if (errorMsg.includes('unknown method')) {
      try {
        const fallbackResult = await manager.rpc('models.list', requestBody.body, 8000) as Record<string, unknown>;
        /* models.list 返回 { models: [...] } 格式，需要提取 models 数组 */
        const models = (Array.isArray(fallbackResult?.models) ? fallbackResult.models : fallbackResult) as unknown[];
        const items = Array.isArray(models) ? models : [];
        return { result: normalizeCatalogItems(items) };
      } catch {
        /* 回退也失败则返回空列表 */
        return { result: [] };
      }
    }
    /* 其他错误返回空列表 */
    return { result: [], error: errorMsg };
  }
}
