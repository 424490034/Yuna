/**
 * IDE 模型条目 → 平台（OpenClaw）账户解析（纯函数，便于单测）
 *
 * 触发条件（平台来源/无本地凭证的条目优先走平台账户）：
 * - 条目 provider 带 migratedToAccountId（存量迁移标记）；
 * - providerId 为桥接前缀（ocp- / oc-，来自模型目录落地或平台只读分组）；
 * - 本地 provider 未配置 apiKey。
 *
 * 命中时按 requestName 定位账户：
 * - 复合格式 `providerKey/modelId`（目录落地条目）按 providerKey 匹配账户 id / 运行时 key；
 * - 迁移条目 requestName 为裸模型 id，直接使用迁移目标账户；
 * 未命中返回 null，由调用方回退本地 provider 解析。
 */

/** 缓存账户条目的最小形状（与 openclawAccountCache 一致，解耦导入） */
export interface PlatformAccountLike {
  /** 账户 id */
  id: string;
  /** 厂商标识 */
  vendorId: string;
  /** 生效接口地址 */
  baseUrl: string;
  /** 生效 API 协议 */
  apiProtocol: string;
  /** 有效 API Key */
  apiKey: string;
  /** 运行时 key */
  runtimeKey: string;
  /** 自定义请求头（可选透传） */
  headers?: Record<string, string>;
  /** Anthropic 接口版本覆盖（opt-in；账户配置时透传） */
  anthropicApiVersion?: string;
}

/** 平台解析输入（条目 + provider 快照的最小形状） */
export interface IdePlatformResolveInput {
  /** 模型条目快照（ocm- 桥接条目依赖 id 定位账户与模型） */
  entry: { id?: string; requestName?: string };
  /** 条目归属 provider 快照（可能缺失） */
  provider: {
    /** 本地 provider id（桥接条目带 ocp-/oc- 前缀） */
    providerId?: string;
    apiKey?: string;
    migratedToAccountId?: string;
  } | null;
}

/** 平台解析产出（与 IdeModelResolution.config 形状一致） */
export interface IdePlatformResolveResult {
  /** 运行时 provider key（modelRef 前缀） */
  providerKey: string;
  /** 账户 id */
  accountId: string;
  /** 厂商标识 */
  vendorId: string;
  /** 裸模型 id */
  modelId: string;
  /** 完整模型引用（providerKey/modelId） */
  modelRef: string;
  /** 生效接口地址 */
  baseUrl: string;
  /** 有效 API Key */
  apiKey: string;
  /** 生效 API 协议 */
  apiProtocol: string;
  /** 自定义请求头（账户配置时透传） */
  headers?: Record<string, string>;
  /** Anthropic 接口版本覆盖（opt-in；账户配置时透传） */
  anthropicApiVersion?: string;
}

/** 桥接 providerId 前缀（模型目录落地 oc- / 平台只读分组 ocp-） */
const BRIDGE_PROVIDER_ID_PREFIXES = ['ocp-', 'oc-'] as const;

/** 从复合 id 提取 providerKey/modelId（首个 / 分隔；无 / 或格式非法返回 null） */
export function splitPlatformModelRef(
  requestName: string,
): { providerKey: string; modelId: string } | null {
  const value = requestName.trim();
  const separatorIndex = value.indexOf('/');
  if (separatorIndex <= 0 || separatorIndex >= value.length - 1) {
    return null;
  }
  return {
    providerKey: value.slice(0, separatorIndex),
    modelId: value.slice(separatorIndex + 1),
  };
}

/** 平台只读分组条目的 entry id 前缀（ocm-<accountKey>-<requestName>，由设置页桥接生成） */
const PLATFORM_ENTRY_ID_PREFIX = 'ocm-';
/** 平台只读分组条目 id 中 accountKey 与 requestName 的分隔符（requestName 可含 -，须最长匹配账户） */
const PLATFORM_ENTRY_ID_ACCOUNT_SEPARATOR = '-';

/**
 * 解析 ocm- 条目 id 的账户与模型段（ocm-<accountKey>-<requestName>）。
 * requestName 本身可含 -，按「账户 id/runtimeKey 最长前缀匹配」切分账户与模型名；
 * 无账户命中时返回 null，由调用方回退本地解析。
 */
function splitPlatformEntryId(
  entryId: string,
  accounts: PlatformAccountLike[],
): { account: PlatformAccountLike; modelId: string } | null {
  const rest = entryId.slice(PLATFORM_ENTRY_ID_PREFIX.length);
  // info 账户段候选：账户 id 或运行时 key 均为合法前缀，取最长匹配避免 requestName 含 - 被误切
  let best: { account: PlatformAccountLike; index: number } | null = null;
  for (const candidate of accounts) {
    for (const key of new Set([candidate.id, candidate.runtimeKey])) {
      if (!key) {
        continue;
      }
      const withSep = `${key}${PLATFORM_ENTRY_ID_ACCOUNT_SEPARATOR}`;
      if (rest.startsWith(withSep)) {
        const index = withSep.length;
        if (!best || index > best.index) {
          best = { account: candidate, index };
        }
      }
    }
  }
  if (best) {
    // info 模型段为空（如磁盘脏数据 ocm-<key>-）时视为不可解析，避免产出空模型引用
    const modelId = rest.slice(best.index);
    if (!modelId) {
      return null;
    }
    return { account: best.account, modelId };
  }
  // info 无账户命中（含 requestName 缺失场景）：无法确定请求目标，返回 null 由调用方回退本地解析
  return null;
}

/** 判定条目是否应尝试平台账户解析 */
export function shouldResolveViaPlatformAccount(
  input: IdePlatformResolveInput,
): boolean {
  // info 存量迁移条目：始终优先平台账户
  if (input.provider?.migratedToAccountId) {
    return true;
  }
  // info 本地 provider 缺失或未配置 apiKey：尝试平台账户兜底
  if (!input.provider || !input.provider.apiKey?.trim()) {
    return true;
  }
  // info 桥接落地条目（目录选择/平台分组引用）
  return BRIDGE_PROVIDER_ID_PREFIXES.some((prefix) =>
    input.provider?.providerId?.startsWith(prefix),
  );
}

/** 执行平台解析；未命中返回 null（调用方回退本地 provider 解析） */
export function resolveIdeModelFromPlatformAccounts(
  input: IdePlatformResolveInput,
  accounts: PlatformAccountLike[],
): IdePlatformResolveResult | null {
  if (!shouldResolveViaPlatformAccount(input)) {
    return null;
  }
  const requestName = (input.entry.requestName ?? '').trim();
  if (!requestName) {
    return null;
  }

  let account: PlatformAccountLike | undefined;
  let modelId = '';

  // info 平台只读分组条目（ocm-<accountKey>-<requestName>）：entry id 携带账户与模型段，按最长前缀定位账户
  const entryId = (input.entry.id ?? '').trim();
  if (entryId.startsWith(PLATFORM_ENTRY_ID_PREFIX)) {
    const parsed = splitPlatformEntryId(entryId, accounts);
    if (!parsed || !parsed.account.apiKey.trim()) {
      return null;
    }
    return {
      providerKey: parsed.account.runtimeKey || parsed.account.id,
      accountId: parsed.account.id,
      vendorId: parsed.account.vendorId,
      modelId: parsed.modelId,
      modelRef: `${parsed.account.runtimeKey || parsed.account.id}/${parsed.modelId}`,
      baseUrl: parsed.account.baseUrl,
      apiKey: parsed.account.apiKey,
      apiProtocol: parsed.account.apiProtocol,
      ...(parsed.account.headers ? { headers: parsed.account.headers } : {}),
      ...(parsed.account.anthropicApiVersion
        ? { anthropicApiVersion: parsed.account.anthropicApiVersion }
        : {}),
    };
  }

  if (input.provider?.migratedToAccountId) {
    // info 迁移条目：按迁移目标账户 id 精确匹配，requestName 即裸模型 id
    account = accounts.find(
      (candidate) => candidate.id === input.provider?.migratedToAccountId,
    );
    modelId = requestName;
  } else {
    // info 桥接条目：requestName 为 providerKey/modelId 复合格式
    const parsed = splitPlatformModelRef(requestName);
    if (!parsed) {
      return null;
    }
    account = accounts.find(
      (candidate) =>
        candidate.id === parsed.providerKey ||
        candidate.runtimeKey === parsed.providerKey,
    );
    modelId = parsed.modelId;
  }

  if (!account || !account.apiKey.trim()) {
    return null;
  }

  return {
    // info 口径采用主路径：providerKey/modelRef 使用运行时 key（与 Gateway/日志/用量分组一致）
    providerKey: account.runtimeKey || account.id,
    accountId: account.id,
    vendorId: account.vendorId,
    modelId,
    modelRef: `${account.runtimeKey || account.id}/${modelId}`,
    baseUrl: account.baseUrl,
    apiKey: account.apiKey,
    apiProtocol: account.apiProtocol,
    ...(account.headers ? { headers: account.headers } : {}),
    ...(account.anthropicApiVersion ? { anthropicApiVersion: account.anthropicApiVersion } : {}),
  };
}
