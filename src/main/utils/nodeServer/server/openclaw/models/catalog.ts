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
import {
  mergeCatalogs,
  readGatewayCatalogItems,
  type ProviderCatalogItem,
} from './catalogCore';

/* 模型目录请求参数 */
interface ModelsCatalogRequest {
  /* 提供商过滤 */
  provider?: string;
}

/* 模型目录响应 */
interface ModelsCatalogResponse {
  /* 模型目录列表 */
  result?: ProviderCatalogItem[];
  /* 错误信息 */
  error?: string;
}

/* 从本地账户配置与内置静态模型构建模型目录（Gateway 未连接时回退，不依赖网关） */
async function buildLocalCatalog(): Promise<ProviderCatalogItem[]> {
  try {
    const providerService = getProviderService();
    const accounts = await providerService.listAccounts();
    const items: ProviderCatalogItem[] = [];
    const seen = new Set<string>();

    const pushModel = (
      provider: string,
      modelId: string,
      name?: string,
      extra?: Partial<ProviderCatalogItem>,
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
      /* 内置静态模型（zai/moonshot/minimax 等）：目录不依赖账户是否已配置密钥 */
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

/* 获取模型目录（可复用）：返回合并后的模型目录条目 */
export async function readModelsCatalog(
  requestBody: ModelsCatalogRequest,
): Promise<ProviderCatalogItem[]> {
  const manager = getGatewayManager();

  /* 本地账户目录始终作为结果基础（provider = 账户 id，与前端账户一致，保证配置弹框模型下拉可用） */
  const localItems = await buildLocalCatalog();

  /* Gateway 未连接时直接返回本地目录 */
  if (!manager.isConnected()) {
    return localItems;
  }

  /* 网关已连接：优先尝试 models.catalog，不支持时回退到 models.list，再与本地目录合并 */
  let gatewayItems: ProviderCatalogItem[] = [];
  try {
    const result = await manager.rpc('models.catalog', requestBody, 8000);
    gatewayItems = readGatewayCatalogItems(result);
  } catch (err) {
    const errorMsg = String(err);
    /* Gateway 不支持 models.catalog 方法时，回退到 models.list */
    if (errorMsg.includes('unknown method')) {
      try {
        const fallbackResult = await manager.rpc('models.list', requestBody, 8000);
        /* models.list 返回 { models: [...] } 或数组，统一按目录项归一 */
        gatewayItems = readGatewayCatalogItems(fallbackResult);
      } catch {
        /* 回退也失败则仅保留本地目录 */
      }
    }
    /* 其他错误仅保留本地目录 */
  }

  return mergeCatalogs(localItems, gatewayItems);
}

/* 获取模型目录 */
export default async function ({ requestBody }: LogicFuncProps<ModelsCatalogResponse, ModelsCatalogRequest>) {
  return { result: await readModelsCatalog(requestBody.body) };
}
