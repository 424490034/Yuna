/**
 * 模型目录处理器
 * 优先通过 Gateway RPC 代理 models.catalog 请求
 * 获取模型目录（含能力信息）
 * 当 Gateway 不支持 models.catalog 时，回退到 models.list
 * 当 Gateway 未连接时，回退到本地构建模型目录（不依赖网关）
 */
import { getGatewayManager } from '../instance';
import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import { getProviderConfig } from '../../../../openclaw/utils/provider-registry';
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
  /* 是否支持推理 */
  supportsReasoning?: boolean;
  /* 是否支持图像输入 */
  supportsImage?: boolean;
}

/* 将模型目录项的 id 规范化为 provider/model 格式 */
function normalizeModelId(item: Record<string, unknown>): ModelCatalogItem {
  const id = typeof item.id === 'string' ? item.id : '';
  const provider = typeof item.provider === 'string' ? item.provider : '';
  const name = typeof item.name === 'string' ? item.name : id;
  const contextWindow = typeof item.contextWindow === 'number' ? item.contextWindow : undefined;
  const type = typeof item.type === 'string' ? item.type : undefined;
  const supportsReasoning =
    typeof item.supportsReasoning === 'boolean' ? item.supportsReasoning : undefined;
  const supportsImage = typeof item.supportsImage === 'boolean' ? item.supportsImage : undefined;
  /* 如果 id 不包含 /，则组合为 provider/model 格式 */
  const normalizedId = id.includes('/') ? id : (provider && id ? `${provider}/${id}` : id);
  return { id: normalizedId, name, provider, contextWindow, type, supportsReasoning, supportsImage };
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

/* 从本地账户配置与内置静态模型构建模型目录（Gateway 未连接时回退，不依赖网关） */
async function buildLocalCatalog(): Promise<ModelCatalogItem[]> {
  try {
    const providerService = getProviderService();
    const accounts = await providerService.listAccounts();
    const items: ModelCatalogItem[] = [];
    const seen = new Set<string>();

    const pushModel = (
      provider: string,
      modelId: string,
      name?: string,
      extra?: Partial<ModelCatalogItem>,
    ) => {
      if (!provider || !modelId) return;
      const id = `${provider}/${modelId}`;
      if (seen.has(id)) return;
      seen.add(id);
      items.push({ id, name: name ?? modelId, provider, ...extra });
    };

    for (const account of accounts) {
      const provider = account.id;
      /* 当前选中的模型 */
      if (account.model) pushModel(provider, account.model);
      /* openclaw.json 配置的模型列表（customModels 已剥离 provider 前缀） */
      for (const modelId of account.metadata?.customModels ?? []) {
        if (modelId) pushModel(provider, modelId);
      }
      /* 内置静态模型（zai/moonshot/minimax 等） */
      const staticModels = getProviderConfig(account.vendorId)?.models ?? [];
      for (const model of staticModels) {
        const input = Array.isArray(model.input) ? model.input : undefined;
        pushModel(provider, model.id, model.name, {
          contextWindow: typeof model.contextWindow === 'number' ? model.contextWindow : undefined,
          type: 'text',
          supportsReasoning: typeof model.reasoning === 'boolean' ? model.reasoning : undefined,
          supportsImage: input?.includes('image'),
        });
      }
    }
    return items;
  } catch {
    return [];
  }
}

/* 合并本地账户目录与网关目录（本地优先：provider 与前端账户 id 一致；网关按 id 补充能力信息与额外模型） */
function mergeCatalogs(
  localItems: ModelCatalogItem[],
  gatewayItems: ModelCatalogItem[],
): ModelCatalogItem[] {
  const byId = new Map<string, ModelCatalogItem>();
  for (const item of localItems) {
    byId.set(item.id, { ...item });
  }
  for (const item of gatewayItems) {
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, { ...item });
    } else {
      /* 本地项保留 provider（与账户 id 一致），网关项补齐缺失的能力字段 */
      byId.set(item.id, { ...existing, ...item, id: existing.id, provider: existing.provider });
    }
  }
  return Array.from(byId.values());
}

/* 获取模型目录 */
export default async function ({ requestBody }: LogicFuncProps<ModelsCatalogResponse, ModelsCatalogRequest>) {
  const manager = getGatewayManager();

  /* 本地账户目录始终作为结果基础（provider = 账户 id，与前端账户一致，保证配置弹框模型下拉可用） */
  const localItems = await buildLocalCatalog();

  /* Gateway 未连接时直接返回本地目录 */
  if (!manager.isConnected()) {
    return { result: localItems };
  }

  /* 网关已连接：优先尝试 models.catalog，不支持时回退到 models.list，再与本地目录合并 */
  let gatewayItems: ModelCatalogItem[] = [];
  try {
    const result = await manager.rpc('models.catalog', requestBody.body, 8000);
    gatewayItems = normalizeCatalogItems(Array.isArray(result) ? result : []);
  } catch (err) {
    const errorMsg = String(err);
    /* Gateway 不支持 models.catalog 方法时，回退到 models.list */
    if (errorMsg.includes('unknown method')) {
      try {
        const fallbackResult = await manager.rpc('models.list', requestBody.body, 8000) as Record<string, unknown>;
        /* models.list 返回 { models: [...] } 格式，需要提取 models 数组 */
        const models = (Array.isArray(fallbackResult?.models) ? fallbackResult.models : fallbackResult) as unknown[];
        gatewayItems = normalizeCatalogItems(Array.isArray(models) ? models : []);
      } catch {
        /* 回退也失败则仅保留本地目录 */
      }
    }
    /* 其他错误仅保留本地目录 */
  }

  return { result: mergeCatalogs(localItems, gatewayItems) };
}
