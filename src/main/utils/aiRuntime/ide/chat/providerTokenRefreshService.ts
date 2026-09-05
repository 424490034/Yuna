/**
 * providerTokenRefreshService — OAuth provider token 刷新协调器（settings store 读写）
 *
 * 消费挂点在轮次入口：runIdeChatTurn / ideTeamOrchestrator 专家执行前调用
 * ensureFreshIdeProviderToken(modelId)，对目标 provider 的 codexAuth/oauthAuth
 * 做「到期前 5 分钟刷新 → RMW 写回 store」。刷新失败不阻断轮次（沿用旧 token，
 * 由既有请求错误路径兜底）。
 */
import Store from 'electron-store';
import { StoreStorageKey } from '../../../../consts';
import { aiLogger } from '../../../logger';
import {
  isTokenExpiring,
  refreshAntigravityToken,
  refreshClaudeToken,
  refreshCodexToken,
  type ProviderTokenRefreshResult,
} from './providerTokenRefreshCore';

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

/** IDE 设置存储（与 ideChatService/settingsRpc 同一文件；conf 文件监视保持跨实例可见） */
const store = new Store<Record<string, unknown>>({
  name: 'ide-async-settings',
});

/** in-flight 刷新去重（providerId → 进行中 Promise；并发轮次共享同一次刷新） */
const inflight = new Map<string, Promise<void>>();

/** 读取设置快照 */
function readSnapshot(): SettingsSnapshot {
  return (store.get(StoreStorageKey.IdeAsyncSettingsStore) as SettingsSnapshot | undefined) ?? {};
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
): { kind: 'codex' | 'claude' | 'antigravity'; refreshToken: string; expiresAt: unknown } | null {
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

/** 按通道分发刷新调用 */
async function dispatchRefresh(
  kind: 'codex' | 'claude' | 'antigravity',
  refreshToken: string,
): Promise<ProviderTokenRefreshResult> {
  if (kind === 'codex') {
    return refreshCodexToken(refreshToken);
  }
  if (kind === 'claude') {
    return refreshClaudeToken(refreshToken);
  }
  return refreshAntigravityToken(refreshToken);
}

/** 刷新并写回 store（RMW；同 provider 单点更新） */
async function refreshAndPersist(providerId: string, kind: 'codex' | 'claude' | 'antigravity', refreshToken: string): Promise<void> {
  const result = await dispatchRefresh(kind, refreshToken);
  const now = Date.now();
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
    };
  } else if (kind !== 'codex' && provider.oauthAuth && typeof provider.oauthAuth === 'object') {
    provider.oauthAuth = {
      ...provider.oauthAuth,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken ?? refreshToken,
      expiresAt: result.expiresAtMs,
      lastRefreshAt: now,
    };
  }
  store.set(StoreStorageKey.IdeAsyncSettingsStore, snapshot as unknown as Record<string, unknown>);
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
    if (!target || !isTokenExpiring(target.expiresAt, Date.now())) {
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
