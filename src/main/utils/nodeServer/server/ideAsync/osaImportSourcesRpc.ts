/**
 * osaImportSourcesRpc — SA（Super Agent）从 IDE 导入模型的数据源聚合 RPC
 *
 * SA 的 IdeImport 原先读 IDE 设置快照（/ide/settings/rpc）取提供商与模型：
 * 快照里提供商 id 是 ocp-<平台账户id> 形态，与网关上游解析（listAccounts()）用的
 * openclaw 账户 id（custom-customb2 等运行时 key 形态）不是一套体系，剥前缀猜
 * id 导致网关绑定与上游对不上（调用报 Provider 未找到），且快照不含明文密钥
 * （平台账户的 key 在 electron-store / openclaw auth-profiles），直连导入创建
 * 出的提供商没有 API Key（「还没填 API Key」）。
 *
 * 本 RPC 以上游同口径数据为准聚合一份导入源：
 * - 账户 id / baseUrl / apiProtocol 取 providerService.listAccounts()（与网关
 *   resolveGatewayModelAddress、直连运行时 resolveRuntimeConfigForAccount 同口径，
 *   由此产生的网关绑定 id 与模型地址必然可解析）；
 * - 明文 key 取 resolveAccountApiKey（与运行时同口径：electron-store 优先，
 *   miss 回退 openclaw auth-profiles）；
 * - 模型清单取账户 customModels + 主模型（与网关可路由集合同口径），展示名与
 *   视觉标注从 IDE 设置快照条目按裸模型 id 匹配补齐（两套 id 体系无可靠关联，
 *   模型名本身即唯一业务键）。
 */
import type { LogicFuncProps } from '../../router';
import { getProviderService } from '../../../openclaw/services/providers/provider-service';
import { resolveAccountApiKey } from '../../../aiRuntime/core/resolveAIAssistantRuntimeConfig';
import { getIdeYunaSettingsStore } from '../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../consts';

/** IDE 设置快照中模型条目形状（取展示名与视觉标注所需最小集） */
interface IdeModelEntry {
  id?: string;
  providerId?: string;
  displayName?: string;
  requestName?: string;
  supportsVision?: boolean;
}

/** 聚合后的导入模型条目 */
export interface OsaImportModelSource {
  /** 上游真实模型名（发请求用的裸名；主模型可能是 "provider/model" 复合名，取尾段） */
  modelId: string;
  /** 展示名（IDE 条目 displayName 优先，缺省用 modelId） */
  modelLabel: string;
  /** 是否支持视觉（IDE 条目标注；未标注缺省 false） */
  supportsVision: boolean;
}

/** 聚合后的导入提供商条目 */
export interface OsaImportProviderSource {
  /** 上游真实账户 id（网关绑定与直连运行时都认这个 id） */
  accountId: string;
  /** 展示名 */
  label: string;
  /** 接口地址（上游运行时 baseUrl，OSA 直连可直接用） */
  baseUrl: string;
  /** API 协议（openai-completions / anthropic-messages / openai-responses / google-gemini） */
  apiProtocol: string;
  /** 明文密钥（与运行时同口径；空串表示该账户没有可用 key，仅网关模式可导入） */
  apiKey: string;
  /** 是否为默认账户 */
  isDefault: boolean;
  /** 该账户下可导入的模型清单 */
  models: OsaImportModelSource[];
}

export type OsaImportSourcesResp = {
  ok: boolean;
  providers?: OsaImportProviderSource[];
  error?: string;
};

/** 提取纯模型名：主模型可能存成 "providerKey/modelId" 复合名（与运行时取尾段同规则） */
function bareModelId(raw: string): string {
  const idx = raw.lastIndexOf('/');
  return idx >= 0 ? raw.slice(idx + 1) : raw;
}

/** 读 IDE 设置快照中的模型条目（读不到返回空表，不阻塞聚合） */
function readIdeModelEntries(): IdeModelEntry[] {
  try {
    const store = getIdeYunaSettingsStore();
    const snapshot = store.get(StoreStorageKey.IdeYunaSettingsStore) as
      | { models?: { entries?: IdeModelEntry[] } }
      | undefined;
    const entries = snapshot?.models?.entries;
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

/** 按裸模型 id 找 IDE 条目：requestName 可能带 provider 前缀（x/y 形），比对尾段 */
function findIdeEntryByModelId(
  entries: IdeModelEntry[],
  modelId: string,
): IdeModelEntry | undefined {
  return entries.find((e) => {
    const raw = (e.requestName ?? e.id ?? '').trim();
    if (!raw) return false;
    const idx = raw.lastIndexOf('/');
    return (idx >= 0 ? raw.slice(idx + 1) : raw) === modelId;
  });
}

/** /ide/osa-import/sources 入口：聚合上游同口径的账户 + 明文 key + 模型清单 */
export default async function (
  _props: LogicFuncProps<Record<string, unknown>, unknown>,
): Promise<OsaImportSourcesResp> {
  try {
    const accounts = await getProviderService().listAccounts();
    const ideEntries = readIdeModelEntries();
    const providers: OsaImportProviderSource[] = [];
    for (const account of accounts) {
      if (!account.enabled) continue;
      const apiKey = await resolveAccountApiKey(account.id, account.vendorId);
      // 模型集合：customModels（用户显式勾选的多模型）优先，主模型兜底，去重
      const seen = new Set<string>();
      const models: OsaImportModelSource[] = [];
      const pushModel = (raw: string): void => {
        const modelId = bareModelId(raw.trim());
        if (!modelId || seen.has(modelId)) return;
        seen.add(modelId);
        const ide = findIdeEntryByModelId(ideEntries, modelId);
        models.push({
          modelId,
          modelLabel: ide?.displayName || modelId,
          supportsVision: ide?.supportsVision === true,
        });
      };
      for (const custom of account.metadata?.customModels ?? []) {
        if (custom) pushModel(custom);
      }
      if (account.model) pushModel(account.model);
      // 无模型的账户导入后无模型可选，不进列表
      if (models.length === 0) continue;
      providers.push({
        accountId: account.id,
        label: account.label || account.id,
        baseUrl: (account.baseUrl ?? '').trim(),
        apiProtocol: account.apiProtocol ?? 'openai-completions',
        apiKey: apiKey ?? '',
        isDefault: account.isDefault === true,
        models,
      });
    }
    return { ok: true, providers };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
