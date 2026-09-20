/**
 * providerTokenRefreshService — OAuth provider token 刷新协调器（settings store 读写）
 *
 * 消费挂点在轮次入口：runIdeChatTurn / ideTeamOrchestrator 专家执行前调用
 * ensureFreshIdeProviderToken(modelId)，对目标 provider 的 codexAuth/oauthAuth
 * 做「到期前 5 分钟刷新 → RMW 写回 store」。刷新失败不阻断轮次（沿用旧 token，
 * 由既有请求错误路径兜底）。
 */
import { StoreStorageKey } from '../../../../consts';
import { aiLogger } from '../../../logger';
import { customFetch } from '../../observability/customFetch';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';
import {
  isTokenExpiring,
  refreshAntigravityToken,
  refreshClaudeToken,
  refreshCodexToken,
  type ProviderTokenRefreshResult,
} from './providerTokenRefreshCore';
import { fetchAntigravityProjectId } from '../../../nodeServer/server/ideAsync/antigravityOauth';
import { stripLeakedMockModels } from '../../../nodeServer/server/ideAsync/settingsSnapshotSanitize';

/** provider 的 codexAuth 宽松形状 */
interface CodexAuthLike {
  accessToken?: unknown;
  refreshToken?: unknown;
  expiresAt?: unknown;
  [key: string]: unknown;
}

/** provider 的 oauthAuth 宽松形状 */
interface OauthAuthLike {
  provider?: unknown;
  accessToken?: unknown;
  refreshToken?: unknown;
  expiresAt?: unknown;
  [key: string]: unknown;
}

/** provider 宽松形状（models.providers[] 条目） */
interface ProviderRecord {
  id?: unknown;
  apiKey?: unknown;
  codexAuth?: CodexAuthLike;
  oauthAuth?: OauthAuthLike;
  [key: string]: unknown;
}

/** settings 快照宽松形状 */
interface SettingsSnapshot {
  defaultModel?: unknown;
  models?: {
    providers?: unknown;
    entries?: unknown;
  };
}

/** 模型条目宽松形状（provider 定位用） */
interface ModelEntryRecord {
  id?: unknown;
  providerId?: unknown;
}

/** OAuth 通道类型 */
type OauthKind = 'codex' | 'claude' | 'antigravity';

/** 过期判定提前量分级（对齐 Async refreshLeadMs：codex 5 天 / claude 4 小时 / antigravity 5 分钟） */
const TOKEN_REFRESH_LEAD_MS: Record<OauthKind, number> = {
  codex: 5 * 24 * 60 * 60 * 1000,
  claude: 4 * 60 * 60 * 1000,
  antigravity: 300_000,
};

/** 解析 JWT payload claims（刷新后派生字段回写数据源；失败返回 null） */
function decodeJwtClaims(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return null;
    }
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 从 codex id_token/access_token claims 提取账户派生字段（对齐 Async 刷新后重取语义） */
function extractCodexClaims(
  idToken: string,
  accessToken: string,
): { accountId?: string; planType?: string; email?: string } {
  const claims =
    decodeJwtClaims(idToken) ?? decodeJwtClaims(accessToken);
  if (!claims) {
    return {};
  }
  // info codex 把账户 claim 放在 https://api.openai.com/auth 路径下
  const auth = (claims['https://api.openai.com/auth'] ?? {}) as Record<string, unknown>;
  const accountId = typeof auth.chatgpt_account_id === 'string' ? auth.chatgpt_account_id : undefined;
  const planType = typeof auth.chatgpt_plan_type === 'string' ? auth.chatgpt_plan_type : undefined;
  const email =
    typeof claims.email === 'string'
      ? claims.email
      : typeof auth.chatgpt_account_email === 'string'
        ? auth.chatgpt_account_email
        : undefined;
  return {
    ...(accountId ? { accountId } : {}),
    ...(planType ? { planType } : {}),
    ...(email ? { email } : {}),
  };
}

/** IDE 设置存储（与 settingsRpc/ideChatService 共享进程级单例）：
 * 修复跨实例内存缓存导致读陈旧快照后全量覆盖写回、回滚用户刚写入设置的问题 */
const store = getIdeYunaSettingsStore();

/** in-flight 刷新去重（providerId → 进行中 Promise；并发轮次共享同一次刷新） */
const inflight = new Map<string, Promise<void>>();

/** 读取设置快照 */
function readSnapshot(): SettingsSnapshot {
  return (store.get(StoreStorageKey.IdeYunaSettingsStore) as SettingsSnapshot | undefined) ?? {};
}

/** 从快照定位目标 provider（与 resolveIdeModelRuntimeConfig 同一选择逻辑） */
function resolveTargetProvider(
  snapshot: SettingsSnapshot,
  modelId: string | undefined,
): ProviderRecord | null {
  const entries = Array.isArray(snapshot.models?.entries)
    ? (snapshot.models.entries as ModelEntryRecord[])
    : [];
  const providers = Array.isArray(snapshot.models?.providers)
    ? (snapshot.models.providers as ProviderRecord[])
    : [];
  const wanted = modelId?.trim();
  const entry =
    entries.find((e) => typeof e.id === 'string' && e.id === wanted) ??
    entries.find(
      (e) =>
        typeof e.id === 'string' &&
        typeof snapshot.defaultModel === 'string' &&
        e.id === snapshot.defaultModel.trim(),
    ) ??
    entries[0];
  if (!entry || typeof entry.providerId !== 'string') {
    return null;
  }
  return providers.find((p) => p.id === entry.providerId) ?? null;
}

/** 提取待刷新凭证（无 OAuth 凭证/无 refresh token 返回 null） */
function extractRefreshTarget(
  provider: ProviderRecord,
): { kind: OauthKind; refreshToken: string; expiresAt: unknown } | null {
  const codex = provider.codexAuth;
  if (
    codex &&
    typeof codex === 'object' &&
    typeof (codex as CodexAuthLike).refreshToken === 'string'
  ) {
    const auth = codex as CodexAuthLike;
    return { kind: 'codex', refreshToken: auth.refreshToken as string, expiresAt: auth.expiresAt };
  }
  const oauth = provider.oauthAuth;
  const kind = String((typeof oauth === 'object' && oauth ? (oauth as OauthAuthLike).provider : '') ?? '');
  if (
    oauth &&
    typeof oauth === 'object' &&
    (kind === 'claude' || kind === 'antigravity') &&
    typeof (oauth as OauthAuthLike).refreshToken === 'string'
  ) {
    const auth = oauth as OauthAuthLike;
    return { kind: kind as 'claude' | 'antigravity', refreshToken: auth.refreshToken as string, expiresAt: auth.expiresAt };
  }
  return null;
}

/** 按通道分发刷新调用（fetchImpl 注入 customFetch：OAuth 刷新走 Chromium 网络栈继承系统代理，
 * 修复系统代理环境下 token 刷新直连失败导致登录态中断） */
async function dispatchRefresh(
  kind: OauthKind,
  refreshToken: string,
): Promise<ProviderTokenRefreshResult> {
  if (kind === 'codex') {
    return refreshCodexToken(refreshToken, customFetch);
  }
  if (kind === 'claude') {
    return refreshClaudeToken(refreshToken, customFetch);
  }
  return refreshAntigravityToken(refreshToken, customFetch);
}

/** 刷新并写回 store（RMW；同 provider 单点更新；派生字段随刷新重解析回写） */
async function refreshAndPersist(providerId: string, kind: OauthKind, refreshToken: string): Promise<void> {
  const result = await dispatchRefresh(kind, refreshToken);
  const now = Date.now();
  // info 派生字段重解析（对齐 Async 刷新后重取语义）：codex 从新 id_token/access_token claims 取账户/档位；
  // info antigravity 重取 projectId（project 漂移/缺失时自愈）
  let codexDerived: { accountId?: string; planType?: string; email?: string } = {};
  if (kind === 'codex') {
    codexDerived = extractCodexClaims(result.idToken ?? '', result.accessToken);
  }
  let antigravityProjectId: string | undefined;
  if (kind === 'antigravity') {
    try {
      antigravityProjectId = await fetchAntigravityProjectId(result.accessToken);
    } catch {
      /* project 重取失败不阻断写回（沿用旧 project） */
    }
  }
  const snapshot = readSnapshot();
  const providers = Array.isArray(snapshot.models?.providers)
    ? (snapshot.models.providers as ProviderRecord[])
    : [];
  const provider = providers.find((p) => p.id === providerId);
  if (!provider) {
    return;
  }
  // info apiKey 即消费字段（resolveIdeModelRuntimeConfig 读取），与 accessToken 同步更新
  provider.apiKey = result.accessToken;
  if (kind === 'codex' && provider.codexAuth && typeof provider.codexAuth === 'object') {
    provider.codexAuth = {
      ...provider.codexAuth,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken ?? refreshToken,
      expiresAt: result.expiresAtMs,
      lastRefreshAt: now,
      ...(result.idToken ? { idToken: result.idToken } : {}),
      // info 派生字段仅在有值时覆盖（claims 缺失时保留旧值）
      ...(codexDerived.accountId ? { accountId: codexDerived.accountId } : {}),
      ...(codexDerived.planType ? { planType: codexDerived.planType } : {}),
      ...(codexDerived.email ? { email: codexDerived.email } : {}),
    };
  } else if (kind !== 'codex' && provider.oauthAuth && typeof provider.oauthAuth === 'object') {
    provider.oauthAuth = {
      ...provider.oauthAuth,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken ?? refreshToken,
      expiresAt: result.expiresAtMs,
      lastRefreshAt: now,
      ...(antigravityProjectId ? { projectId: antigravityProjectId } : {}),
    };
  }
  // info 写回前剥离 mock 泄漏条目（独立实例内存缓存可能为污染态，防瞬态再污染）
  const { next: sanitized } = stripLeakedMockModels(snapshot as unknown as Record<string, unknown>);
  store.set(StoreStorageKey.IdeYunaSettingsStore, sanitized);
  aiLogger.info(`[ide-token] provider 凭证已刷新: providerId=${providerId} kind=${kind}`);
}

/**
 * 确保目标 provider 的 OAuth 凭证新鲜（轮次入口挂点）
 * @param modelId 模型 id（缺省回落默认模型/首个条目）
 */
export async function ensureFreshIdeProviderToken(modelId?: string): Promise<void> {
  try {
    const snapshot = readSnapshot();
    const provider = resolveTargetProvider(snapshot, modelId);
    if (!provider || typeof provider.id !== 'string') {
      return;
    }
    const target = extractRefreshTarget(provider);
    // info 分通道提前量判定（对齐 Async refreshLeadMs：长有效期 token 提前多天续期，避免临期窗口错过）
    if (
      !target ||
      !isTokenExpiring(target.expiresAt, Date.now(), TOKEN_REFRESH_LEAD_MS[target.kind])
    ) {
      return;
    }
    // info in-flight 去重：并发轮次共享同一次刷新
    const existing = inflight.get(provider.id as string);
    if (existing) {
      await existing;
      return;
    }
    const task = refreshAndPersist(
      provider.id as string,
      target.kind,
      target.refreshToken,
    )
      .catch((err) => {
        // info 刷新失败沿用旧 token，由请求侧既有错误路径兜底
        aiLogger.warn(
          `[ide-token] provider 凭证刷新失败: providerId=${provider.id as string} err=${err instanceof Error ? err.message : String(err)}`,
        );
      })
      .finally(() => {
        inflight.delete(provider.id as string);
      });
    inflight.set(provider.id as string, task);
    await task;
  } catch (err) {
    // info 刷新链路任何异常不阻断对话轮
    aiLogger.warn(`[ide-token] 凭证刷新流程异常: ${err instanceof Error ? err.message : String(err)}`);
  }
}
