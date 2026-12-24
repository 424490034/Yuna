/**
 * openclaw 模型数据桥接 — 设置页"平台已配置"分组数据源
 *
 * 拉取宿主 openclaw 的 provider 列表与模型目录，映射为 IDE 设置页
 * UserLlmProvider / UserModelEntry 形状（只读展示，不参与本地持久化）：
 * - providers/list → ProviderWithKeyInfo[]（id=运行时 key / type=vendorId / apiProtocol / baseUrl）
 * - models/catalog → ModelCatalogItem[]（id="provider/model" 复合格式 / name / provider=account.id）
 *
 * 映射要点（与服务端实现一致）：
 * - catalog 的 provider 字段 = providerService.listAccounts() 的 account.id（zai/openrouter-uuid 等），
 *   与 providers/list 的 id 同口径，因此按 account.id 建立归属关系；
 * - catalog 的 id 已被服务端归一化为 "provider/model"，映射 requestName 时剥离该前缀。
 */
import { axiosInstance } from '../../vendor/renderer/packages/ide/src/config/setupAxios';
import { DEFAULT_MODEL_MAX_OUTPUT_TOKENS, type UserLlmProvider, type UserModelEntry } from '../../utils/modelCatalog';

/** /openclaw/providers/list 单项（宽松形状，ProviderWithKeyInfo） */
export interface OpenClawProviderListItem {
  /** 运行时账户 id（内置=openclaw key 如 zai；UI 创建=uuid 形态） */
  id?: string;
  name?: string;
  /** vendor 标识（zai/anthropic/custom 等；与 id 可能不同） */
  type?: string;
  baseUrl?: string;
  apiProtocol?: string;
  enabled?: boolean;
  hasKey?: boolean;
  /** 账户元数据（多模态开关 enableVision 随账户配置） */
  metadata?: { enableVision?: boolean };
}

/** /openclaw/models/catalog 单项（宽松形状） */
export interface OpenClawCatalogItem {
  /** "provider/model" 复合格式（服务端已归一化） */
  id?: string;
  name?: string;
  /** 归属 account.id（与 providers/list 的 id 同口径） */
  provider?: string;
  contextWindow?: number;
}

/** 桥接结果 */
export interface OpenClawModelBridgeData {
  providers: UserLlmProvider[];
  entries: UserModelEntry[];
}

/** 平台提供商稳定 id 前缀（避免与本地手动 id 冲突） */
const PROVIDER_ID_PREFIX = 'ocp-';

/** openclaw apiProtocol/type → IDE paradigm 映射 */
function toParadigm(type: string | undefined, apiProtocol: string | undefined): UserLlmProvider['paradigm'] {
  const protocol = String(apiProtocol ?? '');
  if (protocol === 'anthropic-messages') return 'anthropic';
  if (protocol === 'google-gemini') return 'gemini';
  if (protocol === 'openai-completions' || protocol === 'openai-responses') return 'openai-compatible';
  // 无显式协议时按供应商标识推断（与 shared 的 PROVIDER_TYPES 一致）
  const vendor = String(type ?? '');
  if (vendor === 'anthropic') return 'anthropic';
  if (vendor === 'google') return 'gemini';
  return 'openai-compatible';
}

/** openclaw provider → IDE UserLlmProvider（id 用 account.id，与 catalog.provider 一致） */
export function mapOpenClawProvider(item: OpenClawProviderListItem): UserLlmProvider | null {
  const accountKey = String(item.id ?? '').trim();
  if (!accountKey) return null;
  const baseURL = typeof item.baseUrl === 'string' ? item.baseUrl.trim() : '';
  return {
    id: `${PROVIDER_ID_PREFIX}${accountKey}`,
    displayName: String(item.name ?? '').trim() || accountKey,
    paradigm: toParadigm(item.type, item.apiProtocol),
    ...(baseURL ? { baseURL } : {}),
  };
}

/** 从 "provider/model" 复合 id 剥离请求名；无前缀时原样返回 */
function stripProviderPrefix(rawId: string, providerKey: string): string {
  const prefix = `${providerKey}/`;
  return rawId.startsWith(prefix) ? rawId.slice(prefix.length) : rawId;
}

/** openclaw catalog item → IDE UserModelEntry */
export function mapOpenClawModel(item: OpenClawCatalogItem): UserModelEntry | null {
  const providerKey = String(item.provider ?? '').trim();
  const compositeId = String(item.id ?? '').trim();
  if (!providerKey || !compositeId) return null;
  const requestName = stripProviderPrefix(compositeId, providerKey);
  if (!requestName) return null;
  const contextWindow =
    typeof item.contextWindow === 'number' && Number.isFinite(item.contextWindow) && item.contextWindow > 0
      ? Math.floor(item.contextWindow)
      : undefined;
  return {
    id: `ocm-${providerKey}-${requestName}`,
    providerId: `${PROVIDER_ID_PREFIX}${providerKey}`,
    displayName: String(item.name ?? '').trim() || requestName,
    requestName,
    maxOutputTokens: DEFAULT_MODEL_MAX_OUTPUT_TOKENS,
    ...(contextWindow != null ? { contextWindowTokens: contextWindow } : {}),
  };
}

/** 宽松读取数组字段 */
function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** 拉取并映射 openclaw 已配置提供商与模型目录；服务不可达返回 null */
export async function fetchOpenClawModelBridge(): Promise<OpenClawModelBridgeData | null> {
  let providerItems: OpenClawProviderListItem[];
  let catalogItems: OpenClawCatalogItem[];
  try {
    const [providerRes, catalogRes] = await Promise.all([
      axiosInstance.get('/openclaw/providers/list'),
      axiosInstance.post('/openclaw/models/catalog', {}),
    ]);
    providerItems = asArray<OpenClawProviderListItem>(providerRes?.data);
    const catalogBody = catalogRes?.data as { result?: unknown } | undefined;
    catalogItems = asArray<OpenClawCatalogItem>(catalogBody?.result);
  } catch {
    return null;
  }

  // info 先建 account.id 索引（即映射后的 ocp- id），孤儿模型（无归属提供商）不展示
  const providers: UserLlmProvider[] = [];
  const providerIdSet = new Set<string>();
  // info 账户多模态开关索引（accountKey → enableVision）：随桥接透传到模型条目
  const visionByAccountKey = new Map<string, boolean>();
  for (const item of providerItems) {
    // 只展示已配置（启用且已配 Key，或本地 ollama 类无 Key 场景也放行 enabled）
    if (item.enabled === false) continue;
    const mapped = mapOpenClawProvider(item);
    if (mapped) {
      providers.push(mapped);
      providerIdSet.add(mapped.id);
      const accountKey = String(item.id ?? '').trim();
      if (accountKey) {
        visionByAccountKey.set(accountKey, item.metadata?.enableVision === true);
      }
    }
  }
  const entries: UserModelEntry[] = [];
  for (const item of catalogItems) {
    const mapped = mapOpenClawModel(item);
    if (mapped && providerIdSet.has(mapped.providerId)) {
      // info 多模态能力为账户级开关桥接（模型目录不携带 vision 字段）
      const accountKey = String(item.provider ?? '').trim();
      entries.push({
        ...mapped,
        ...(visionByAccountKey.get(accountKey) === true ? { supportsVision: true } : {}),
      });
    }
  }
  return { providers, entries };
}
