/**
 * providerOAuthDiscovery — OAuth provider 模型发现纯逻辑（可注入 fetch，无 Electron 依赖）
 *
 * 三通道发现语义：
 * - codex：按 plan 静态表（free/team/plus/pro）
 * - claude：静态全量模型表
 * - antigravity：POST fetchAvailableModels 动态发现 + loadCodeAssist 用量摘要
 */

/** 发现的单个模型描述 */
export interface ProviderOAuthDiscoveredModel {
  /** 模型请求名 */
  id: string;
  /** 展示名 */
  displayName: string;
  /** 上下文窗口 token 上限 */
  contextWindowTokens?: number;
  /** 单次输出 token 上限 */
  maxOutputTokens?: number;
}

/** antigravity 用量摘要 */
export interface ProviderOAuthUsageSummary {
  /** 固定 antigravity */
  provider: 'antigravity';
  /** 采集时间 epoch ms */
  updatedAt: number;
  /** 是否成功解析出额度数据 */
  known: boolean;
  /** 额度是否够用（known 时才有意义） */
  available?: boolean;
  /** 额度类型（GOOGLE_ONE_AI） */
  creditType?: string;
  /** 当前额度 */
  creditAmount?: number;
  /** 最低可用额度阈值 */
  minCreditAmount?: number;
  /** 付费档位 id */
  paidTierId?: string;
}

/** OAuth provider 种类 */
export type OAuthDiscoveryKind = 'codex' | 'claude' | 'antigravity';

/** Claude OAuth 静态模型表（订阅登录可用全量；2026-09 更新至官方当前在售阵容） */
export const CLAUDE_OAUTH_MODELS: ProviderOAuthDiscoveredModel[] = [
  {
    id: 'claude-fable-5-1',
    displayName: 'Claude Fable 5.1',
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 128_000,
  },
  {
    id: 'claude-opus-5',
    displayName: 'Claude Opus 5',
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 128_000,
  },
  {
    id: 'claude-sonnet-5',
    displayName: 'Claude Sonnet 5',
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 128_000,
  },
  {
    id: 'claude-haiku-4-5-20251001',
    displayName: 'Claude 4.5 Haiku',
    contextWindowTokens: 200_000,
    maxOutputTokens: 64_000,
  },
  {
    id: 'claude-sonnet-4-6',
    displayName: 'Claude 4.6 Sonnet',
    contextWindowTokens: 200_000,
    maxOutputTokens: 64_000,
  },
  {
    id: 'claude-opus-4-6',
    displayName: 'Claude 4.6 Opus',
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 128_000,
  },
  {
    id: 'claude-opus-4-7',
    displayName: 'Claude Opus 4.7',
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 128_000,
  },
  {
    id: 'claude-opus-4-5-20251101',
    displayName: 'Claude 4.5 Opus',
    contextWindowTokens: 200_000,
    maxOutputTokens: 64_000,
  },
];

/** Codex 基础模型表（free 档及拼接基底；2026-09 更新至 Codex OAuth 后端当前清单） */
const CODEX_BASE_MODELS: ProviderOAuthDiscoveredModel[] = [
  {
    id: 'gpt-5.4',
    displayName: 'GPT 5.4',
    contextWindowTokens: 1_050_000,
    maxOutputTokens: 128_000,
  },
  {
    id: 'gpt-5.4-mini',
    displayName: 'GPT 5.4 Mini',
    contextWindowTokens: 400_000,
    maxOutputTokens: 128_000,
  },
  {
    id: 'gpt-5.3-codex',
    displayName: 'GPT 5.3 Codex',
    contextWindowTokens: 400_000,
    maxOutputTokens: 128_000,
  },
];

/** Codex plus/pro 完整模型表（含 5.5 与 5.6 系旗舰） */
const CODEX_PLUS_MODELS: ProviderOAuthDiscoveredModel[] = [
  CODEX_BASE_MODELS[0]!,
  CODEX_BASE_MODELS[1]!,
  CODEX_BASE_MODELS[2]!,
  {
    id: 'gpt-5.3-codex-spark',
    displayName: 'GPT 5.3 Codex Spark',
    contextWindowTokens: 128_000,
    maxOutputTokens: 128_000,
  },
  {
    id: 'gpt-5.5',
    displayName: 'GPT 5.5',
    contextWindowTokens: 272_000,
    maxOutputTokens: 128_000,
  },
  {
    id: 'gpt-5.6-sol',
    displayName: 'GPT 5.6 Sol',
    contextWindowTokens: 400_000,
    maxOutputTokens: 128_000,
  },
  {
    id: 'gpt-5.6-terra',
    displayName: 'GPT 5.6 Terra',
    contextWindowTokens: 400_000,
    maxOutputTokens: 128_000,
  },
  {
    id: 'gpt-5.6-luna',
    displayName: 'GPT 5.6 Luna',
    contextWindowTokens: 400_000,
    maxOutputTokens: 128_000,
  },
];

/** Codex team 档追加模型（基础表 + 5.5） */
const CODEX_TEAM_EXTRA_MODEL: ProviderOAuthDiscoveredModel = {
  id: 'gpt-5.5',
  displayName: 'GPT 5.5',
  contextWindowTokens: 272_000,
  maxOutputTokens: 128_000,
};

/** 按 plan 归一化后的 codex 模型表 */
const CODEX_OAUTH_MODELS_BY_PLAN: Record<
  string,
  ProviderOAuthDiscoveredModel[]
> = {
  free: CODEX_BASE_MODELS,
  team: [...CODEX_BASE_MODELS, CODEX_TEAM_EXTRA_MODEL],
  plus: CODEX_PLUS_MODELS,
  pro: CODEX_PLUS_MODELS,
};

/** Cloud Code Assist API 基础端点（生产优先，daily/sandbox 兜底） */
const ANTIGRAVITY_API_ENDPOINT = 'https://cloudcode-pa.googleapis.com';
/** API 版本段 */
const ANTIGRAVITY_API_VERSION = 'v1internal';
/** X-Goog-Api-Client 头（伪装 Cloud Code Shell Editor 插件） */
const ANTIGRAVITY_API_CLIENT = 'google-cloud-sdk vscode_cloudshelleditor/0.1';
/** Client-Metadata 头（IDE 类型声明） */
const ANTIGRAVITY_CLIENT_METADATA =
  '{"ideType":"IDE_UNSPECIFIED","platform":"PLATFORM_UNSPECIFIED","pluginType":"GEMINI"}';
/** fetchAvailableModels 依次尝试的基础 URL 列表 */
const ANTIGRAVITY_MODEL_BASE_URLS = [
  ANTIGRAVITY_API_ENDPOINT,
  'https://daily-cloudcode-pa.googleapis.com',
  'https://daily-cloudcode-pa.sandbox.googleapis.com',
];
/** 动态发现时跳过的内部/实验模型 id 集合 */
const ANTIGRAVITY_SKIPPED_DYNAMIC_MODELS = new Set([
  'chat_20706',
  'chat_23310',
  'tab_flash_lite_preview',
  'tab_jump_flash_lite_preview',
  'gemini-2.5-flash-thinking',
  'gemini-2.5-pro',
]);

/** 归一化 codex plan 类型（未知/缺省回落 pro） */
function normalizeCodexPlanType(planType: string | undefined): string {
  switch ((planType ?? '').trim().toLowerCase()) {
    case 'free':
      return 'free';
    case 'team':
    case 'business':
    case 'go':
      return 'team';
    case 'plus':
      return 'plus';
    case 'pro':
      return 'pro';
    default:
      return 'pro';
  }
}

/** 按 plan 类型返回 codex 模型表（每项拷贝，防外部改写静态表） */
export function codexOAuthModelsForPlan(
  planType: string | undefined,
): ProviderOAuthDiscoveredModel[] {
  const normalized = normalizeCodexPlanType(planType);
  return (
    CODEX_OAUTH_MODELS_BY_PLAN[normalized] ?? CODEX_OAUTH_MODELS_BY_PLAN.pro
  ).map((model) => ({
    ...model,
  }));
}

/** 构造 antigravity API 请求头（Bearer + Cloud Code 插件伪装头） */
function antigravityApiHeaders(accessToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
    'User-Agent': 'google-api-nodejs-client/9.15.1',
    'X-Goog-Api-Client': ANTIGRAVITY_API_CLIENT,
    'Client-Metadata': ANTIGRAVITY_CLIENT_METADATA,
  };
}

/** 未知值转正整数（非法/非正返回 undefined） */
function positiveIntFromUnknown(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.floor(value);
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number.parseInt(value.trim(), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }
  return undefined;
}

/** 未知值转有限浮点数（非法返回 undefined） */
function floatFromUnknown(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number.parseFloat(value.trim());
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** 未知值转普通对象（非对象/数组返回 undefined） */
function objectRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * antigravity 动态模型发现（依次尝试生产/daily/sandbox 端点，全部失败抛最后一个错误）
 */
export async function discoverAntigravityModels(
  accessToken: string,
  projectId?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderOAuthDiscoveredModel[]> {
  const token = accessToken.trim();
  if (!token) {
    return [];
  }
  const normalizedProjectId = projectId?.trim() ?? '';
  const payload = normalizedProjectId ? { project: normalizedProjectId } : {};
  let lastError = '';
  for (const baseURL of ANTIGRAVITY_MODEL_BASE_URLS) {
    try {
      const response = await fetchImpl(
        `${baseURL}/${ANTIGRAVITY_API_VERSION}:fetchAvailableModels`,
        {
          method: 'POST',
          headers: antigravityApiHeaders(token),
          body: JSON.stringify(payload),
        },
      );
      const raw = await response.text();
      if (!response.ok) {
        lastError = raw.trim() || response.statusText;
        continue;
      }
      const body = JSON.parse(raw) as Record<string, unknown>;
      const models = objectRecord(body.models);
      if (!models) {
        lastError = 'response missing models';
        continue;
      }
      const discovered: ProviderOAuthDiscoveredModel[] = [];
      for (const [modelIdRaw, modelDataRaw] of Object.entries(models)) {
        const id = modelIdRaw.trim();
        if (!id || ANTIGRAVITY_SKIPPED_DYNAMIC_MODELS.has(id)) {
          continue;
        }
        const modelData = objectRecord(modelDataRaw) ?? {};
        const displayName =
          typeof modelData.displayName === 'string' &&
          modelData.displayName.trim()
            ? modelData.displayName.trim()
            : id;
        const contextWindowTokens = positiveIntFromUnknown(modelData.maxTokens);
        const maxOutputTokens = positiveIntFromUnknown(
          modelData.maxOutputTokens,
        );
        discovered.push({
          id,
          displayName,
          ...(contextWindowTokens != null ? { contextWindowTokens } : {}),
          ...(maxOutputTokens != null ? { maxOutputTokens } : {}),
        });
      }
      discovered.sort((a, b) =>
        a.id.localeCompare(b.id, undefined, { sensitivity: 'base' }),
      );
      return discovered;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  if (lastError) {
    throw new Error(lastError);
  }
  return [];
}

/** antigravity 用量摘要查询（loadCodeAssist 解析 GOOGLE_ONE_AI 额度） */
export async function fetchAntigravityUsageSummary(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderOAuthUsageSummary | undefined> {
  const token = accessToken.trim();
  if (!token) {
    return undefined;
  }
  const response = await fetchImpl(
    `${ANTIGRAVITY_API_ENDPOINT}/${ANTIGRAVITY_API_VERSION}:loadCodeAssist`,
    {
      method: 'POST',
      headers: antigravityApiHeaders(token),
      body: JSON.stringify({
        metadata: {
          ideType: 'ANTIGRAVITY',
          platform: 'PLATFORM_UNSPECIFIED',
          pluginType: 'GEMINI',
        },
      }),
    },
  );
  const raw = await response.text();
  if (!response.ok) {
    throw new Error(
      `antigravity loadCodeAssist returned ${response.status}: ${raw.trim()}`,
    );
  }
  const body = JSON.parse(raw) as Record<string, unknown>;
  const paidTier = objectRecord(body.paidTier);
  const paidTierId =
    typeof paidTier?.id === 'string' ? paidTier.id.trim() : undefined;
  const credits = paidTier?.availableCredits;
  if (!Array.isArray(credits)) {
    return {
      provider: 'antigravity',
      updatedAt: Date.now(),
      known: true,
      available: false,
      ...(paidTierId ? { paidTierId } : {}),
    };
  }
  for (const rawCredit of credits) {
    const credit = objectRecord(rawCredit);
    if (
      !credit ||
      String(credit.creditType ?? '')
        .trim()
        .toUpperCase() !== 'GOOGLE_ONE_AI'
    ) {
      continue;
    }
    const creditAmount = floatFromUnknown(credit.creditAmount);
    const minCreditAmount = floatFromUnknown(
      credit.minimumCreditAmountForUsage,
    );
    const known = creditAmount != null && minCreditAmount != null;
    return {
      provider: 'antigravity',
      updatedAt: Date.now(),
      known,
      creditType: 'GOOGLE_ONE_AI',
      ...(creditAmount != null ? { creditAmount } : {}),
      ...(minCreditAmount != null ? { minCreditAmount } : {}),
      ...(known ? { available: creditAmount >= minCreditAmount } : {}),
      ...(paidTierId ? { paidTierId } : {}),
    };
  }
  return {
    provider: 'antigravity',
    updatedAt: Date.now(),
    known: true,
    available: false,
    ...(paidTierId ? { paidTierId } : {}),
  };
}

/** 发现凭据（token + 可选 plan/project 上下文） */
export interface OAuthDiscoveryAuth {
  /** 访问令牌 */
  accessToken: string;
  /** codex plan 类型 */
  planType?: string;
  /** codex id_token（planType 缺失时从 claims 兜底推导） */
  idToken?: string;
  /** antigravity Google Cloud 项目 id */
  projectId?: string;
}

/** legacy 合成 antigravity project id 特征 */
const LEGACY_ANTIGRAVITY_PROJECT_RES = [
  /^async-[0-9a-f]{8}$/i,
  /^(useful|bright|swift|calm|bold)-(fuze|wave|spark|flow|core)-[0-9a-f]{5}$/i,
];

/**
 * 归一 antigravity project id：剔除历史登录写入的合成 id（发给发现端点必然异常）
 */
export function normalizeAntigravityProjectId(
  projectId: string | undefined,
): string {
  const trimmed = projectId?.trim() ?? '';
  return LEGACY_ANTIGRAVITY_PROJECT_RES.some((re) => re.test(trimmed))
    ? ''
    : trimmed;
}

/** 从 codex id_token claims 推导 plan 类型（失败返回 undefined） */
function codexPlanTypeFromIdToken(
  idToken: string | undefined,
): string | undefined {
  if (!idToken || !idToken.trim()) {
    return undefined;
  }
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) {
      return undefined;
    }
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const claims = JSON.parse(
      Buffer.from(padded, 'base64').toString('utf8'),
    ) as Record<string, unknown>;
    const auth = (claims['https://api.openai.com/auth'] ?? {}) as Record<
      string,
      unknown
    >;
    return typeof auth.chatgpt_plan_type === 'string' && auth.chatgpt_plan_type
      ? auth.chatgpt_plan_type
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 按 provider 种类发现模型（codex/claude 静态表同步返回，antigravity 走 API 失败抛错）
 */
export async function discoverModelsForOAuthKind(
  kind: OAuthDiscoveryKind,
  auth: OAuthDiscoveryAuth,
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderOAuthDiscoveredModel[]> {
  if (kind === 'codex') {
    // info plan 兜底：planType 缺失时从 id_token claims 推导（防 free 用户按 pro 全表看到不可用模型）
    return codexOAuthModelsForPlan(
      auth.planType ?? codexPlanTypeFromIdToken(auth.idToken),
    );
  }
  if (kind === 'claude') {
    return CLAUDE_OAUTH_MODELS.map((model) => ({ ...model }));
  }
  return discoverAntigravityModels(
    auth.accessToken,
    normalizeAntigravityProjectId(auth.projectId),
    fetchImpl,
  );
}

/**
 * 按 provider 种类查询用量摘要（仅 antigravity 有语义，其余返回 undefined）
 */
export async function fetchUsageSummaryForOAuthKind(
  kind: OAuthDiscoveryKind,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderOAuthUsageSummary | undefined> {
  if (kind !== 'antigravity') {
    return undefined;
  }
  return fetchAntigravityUsageSummary(accessToken, fetchImpl);
}

/** fast tier 判定依据（来自账号元数据/用量/实时拒绝） */
export interface FastTierAccountHint {
  /** 该凭据在当前模型上是否已被实时拒绝 fast 档 */
  liveRefusal?: boolean;
  /** discovery 账号表声明的可用档位（如 priority） */
  advertisedTiers?: readonly string[];
  /** Claude fast-mode 用量是否开启 */
  fastMode?: boolean;
  /** extra usage 额度是否已耗尽 */
  extraUsageExhausted?: boolean;
}

/** fast tier 判定结论 */
export interface FastTierEligibility {
  /** 是否可优先选择该凭据 */
  eligible: boolean;
  /** 判定依据 */
  reason: 'live-refusal' | 'account-tier' | 'usage-gate' | 'no-gate';
}

/**
 * fast tier 选择算法：实时拒绝一票否决；有账号档位时按档位裁决；
 * 否则回退 Claude fast-mode 用量门（fastMode 开启且 extra usage 未耗尽）。
 * 无任何 gate/账号信息时不做区分（eligible=false），避免误把普通档当 fast。
 */
export function resolveFastTierEligibility(
  hint: FastTierAccountHint | undefined,
): FastTierEligibility {
  if (hint?.liveRefusal === true) {
    return { eligible: false, reason: 'live-refusal' };
  }
  const advertised = (hint?.advertisedTiers ?? [])
    .map((tier) => tier.trim().toLowerCase())
    .filter((tier) => tier !== '');
  if (advertised.length > 0) {
    return {
      eligible: advertised.includes('priority'),
      reason: 'account-tier',
    };
  }
  if (hint?.fastMode !== undefined) {
    return {
      eligible: hint.fastMode === true && hint.extraUsageExhausted !== true,
      reason: 'usage-gate',
    };
  }
  return { eligible: false, reason: 'no-gate' };
}
