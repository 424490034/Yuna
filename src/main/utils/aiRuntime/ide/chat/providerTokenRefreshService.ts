/**
 * providerTokenRefreshService — OAuth provider token 刷新协调器（settings store 读写）
 *
 * 消费挂点在轮次入口：runIdeChatTurn / ideTeamOrchestrator 专家执行前调用
 * ensureFreshIdeProviderToken(modelId)，对目标 provider 的 codexAuth/oauthAuth
 * 做「到期前 5 分钟刷新 → RMW 写回 store」。刷新失败不阻断轮次（沿用旧 token，
 * 由既有请求错误路径兜底）。
 */
import * as os from 'node:os';
import * as path from 'node:path';

import { StoreStorageKey } from '../../../../consts';
import { aiLogger } from '../../../logger';
import { customFetch } from '../../observability/customFetch';
import {
  runOAuthRefreshWithLease,
  type OAuthRefreshLeaseContext,
} from '../../core/oauthRefreshLeaseCore';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';
import {
  oauthKindProviderKey,
  resolveIdeProviderFetch,
} from './ideProviderProxyStore';
import {
  isTokenExpiring,
  mergeRefreshExpiresAt,
  refreshAntigravityToken,
  refreshClaudeToken,
  refreshCodexToken,
  ProviderTokenRefreshError,
  type ProviderTokenRefreshResult,
} from './providerTokenRefreshCore';
import { resolveOAuthRefreshBlock } from '../../compat/providerCompatRegistry';
import { registerAccessTokenRefreshHandler } from '../../core/providerTokenRefreshHook';
import { assertProviderEnabled } from '../../core/providerPolicyCore';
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
  /** 登录绑定的组织标识（刷新时透传 organization_id） */
  activeOrganizationId?: unknown;
  /** 刷新令牌自身到期时间（只允许缩短） */
  refreshExpiresAtMs?: unknown;
  /** dead-grant 软禁用标记 */
  disabled?: unknown;
  /** 瞬时失败退避截止时间 */
  refreshBackoffUntil?: unknown;
  /** 组织策略隔离截止时间（7 天） */
  orgPolicyBlockUntil?: unknown;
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

/** 过期判定提前量分级（codex 5 天 / claude 与 antigravity 5 分钟续期窗口） */
const TOKEN_REFRESH_LEAD_MS: Record<OauthKind, number> = {
  codex: 5 * 24 * 60 * 60 * 1000,
  claude: 300_000,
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

/** 从 codex id_token/access_token claims 提取账户派生字段（刷新后重取语义） */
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

/** 刷新租约有效期（覆盖网络刷新与写回，超时后允许他进程接管） */
const REFRESH_LEASE_TTL_MS = 120_000;

/** 等待他进程释放刷新租约的窗口 */
const REFRESH_LEASE_WAIT_MS = 15_000;

/** 设置存储不可定位时的租约目录回退（进程级临时目录，仅存归属元数据） */
const DEFAULT_REFRESH_LEASE_DIR = path.join(os.tmpdir(), `yuna-oauth-leases-${process.pid}`);

/** 解析刷新租约目录：与设置存储同目录，确保多进程看到同一把锁 */
function resolveRefreshLeaseDir(): string {
  const storePath = (store as unknown as { path?: unknown }).path;
  return typeof storePath === 'string' && storePath.trim()
    ? path.join(path.dirname(storePath), 'oauth-refresh-leases')
    : DEFAULT_REFRESH_LEASE_DIR;
}

/** in-flight 刷新去重（providerId → 进行中 Promise；并发轮次共享同一次刷新） */
const inflight = new Map<string, Promise<void>>();

/** 瞬时失败退避内存态（providerId → 可再次刷新的时间；持久态同步写回设置） */
const transientBackoff = new Map<string, number>();

/** 清空进程内瞬时退避与在飞去重状态，供用例隔离模块级可变状态 */
export function resetProviderTokenRefreshStateForTests(): void {
  transientBackoff.clear();
  inflight.clear();
}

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

/** 待刷新凭证 */
interface RefreshTarget {
  kind: OauthKind;
  refreshToken: string;
  expiresAt: unknown;
  /** claude 组织标识 */
  organizationId?: string;
  /** 刷新令牌自身到期时间 */
  refreshExpiresAtMs?: number;
}

/** 提取待刷新凭证（无 OAuth 凭证/无 refresh token 返回 null） */
function extractRefreshTarget(provider: ProviderRecord): RefreshTarget | null {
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
    return {
      kind: kind as 'claude' | 'antigravity',
      refreshToken: auth.refreshToken as string,
      expiresAt: auth.expiresAt,
      ...(typeof auth.activeOrganizationId === 'string' && auth.activeOrganizationId.trim()
        ? { organizationId: auth.activeOrganizationId.trim() }
        : {}),
      ...(typeof auth.refreshExpiresAtMs === 'number' && Number.isFinite(auth.refreshExpiresAtMs)
        ? { refreshExpiresAtMs: auth.refreshExpiresAtMs }
        : {}),
    };
  }
  return null;
}

/** 判定 OAuth 凭据是否被隔离（disabled / 组织隔离 / 退化退避） */
function isOAuthCredentialBlocked(
  provider: ProviderRecord,
  options: { ignoreBackoff?: boolean } = {},
): boolean {
  const oauth = provider.oauthAuth;
  if (!oauth || typeof oauth !== 'object') return false;
  const auth = oauth as OauthAuthLike;
  if (auth.disabled === true) return true;
  const now = Date.now();
  if (typeof auth.orgPolicyBlockUntil === 'number' && auth.orgPolicyBlockUntil > now) {
    return true;
  }
  return (
    options.ignoreBackoff !== true &&
    typeof auth.refreshBackoffUntil === 'number' &&
    auth.refreshBackoffUntil > now
  );
}

/** 按通道分发刷新调用（fetchImpl 由调用方注入：默认 customFetch 走 Chromium 网络栈
 * 继承系统代理；启用提供商代理时代理 fetch 优先生效 —— 流式与刷新同走代理，
 * 避免区域封锁时刷新 403 导致凭证死亡） */
async function dispatchRefresh(input: {
  kind: OauthKind;
  refreshToken: string;
  fetchImpl: typeof globalThis.fetch;
  organizationId?: string;
}): Promise<ProviderTokenRefreshResult> {
  const { kind, refreshToken, fetchImpl, organizationId } = input;
  if (kind === 'codex') {
    return refreshCodexToken(refreshToken, fetchImpl);
  }
  if (kind === 'claude') {
    return refreshClaudeToken(refreshToken, fetchImpl, {
      ...(organizationId ? { organizationId } : {}),
    });
  }
  return refreshAntigravityToken(refreshToken, fetchImpl);
}

/** 刷新请求 */
interface RefreshRequest {
  /** provider 标识 */
  providerId: string;
  /** OAuth 通道 */
  kind: OauthKind;
  /** 待刷新的 refresh token */
  refreshToken: string;
  /** 凭据失效强制刷新（401 原地刷新路径） */
  force?: boolean;
  /** claude 组织标识 */
  organizationId?: string;
  /** 刷新令牌自身到期时间（仅缩短） */
  refreshExpiresAtMs?: number;
}

/** 持租约执行的刷新并写回（RMW；同 provider 单点更新；派生字段随刷新重解析回写） */
async function refreshAndPersistLocked(
  params: RefreshRequest & { lease: OAuthRefreshLeaseContext },
): Promise<void> {
  const { providerId, kind, refreshToken, force, lease } = params;
  // info 拿到跨进程租约后复查：其他进程可能已完成刷新，避免重复消费 refresh token
  const current = readSnapshot();
  const currentProviders = Array.isArray(current.models?.providers)
    ? (current.models.providers as ProviderRecord[])
    : [];
  const currentProvider = currentProviders.find((entry) => entry.id === providerId);
  const latestTarget = currentProvider ? extractRefreshTarget(currentProvider) : null;
  if (!latestTarget || latestTarget.kind !== kind) return;
  // info refresh token 已轮换说明他进程已完成刷新，直接沿用其结果
  if (latestTarget.refreshToken !== refreshToken) return;
  if (
    !force &&
    !isTokenExpiring(latestTarget.expiresAt, Date.now(), TOKEN_REFRESH_LEAD_MS[kind])
  ) {
    return;
  }
  // info 已禁用/组织隔离/退避中的凭据不再发起刷新（强制刷新仅跳过退化退避）
  if (
    currentProvider &&
    isOAuthCredentialBlocked(currentProvider, { ignoreBackoff: force === true })
  ) {
    return;
  }
  // info 先定位 provider：代理解析（每提供商覆盖）与写回共用同一记录
  const preSnapshot = readSnapshot();
  const preProviders = Array.isArray(preSnapshot.models?.providers)
    ? (preSnapshot.models.providers as ProviderRecord[])
    : [];
  const provider = preProviders.find((p) => p.id === providerId);
  if (!provider) {
    return;
  }
  // info 停用 provider 不刷新凭证（轮次入口与 401 原地刷新共用本链路）
  assertProviderEnabled(providerId, [
    typeof provider.paradigm === 'string' ? provider.paradigm : '',
  ]);
  // info 目标 provider 的有效代理（覆盖 + 全局 + env 链归并）；未启用回退 customFetch
  // info env 键段优先取记录 paradigm（anthropic/gemini/openai-compatible），旧记录缺省按通道派生
  const providerKey =
    typeof provider.paradigm === 'string' && provider.paradigm.trim()
      ? provider.paradigm.trim()
      : oauthKindProviderKey(kind);
  const refreshFetch = await resolveIdeProviderFetch(
    provider.proxy,
    customFetch,
    providerKey,
  );
  let result: ProviderTokenRefreshResult;
  try {
    result = await dispatchRefresh({
      kind,
      refreshToken,
      fetchImpl: refreshFetch,
      ...(latestTarget.organizationId ? { organizationId: latestTarget.organizationId } : {}),
    });
  } catch (error) {
    await handleRefreshFailure({
      providerId,
      kind,
      refreshToken,
      error,
      lease,
    });
    return;
  }
  const now = Date.now();
  // info 派生字段重解析（刷新后重取语义）：codex 从新 id_token/access_token claims 取账户/档位；
  // info antigravity 重取 projectId（project 漂移/缺失时自愈）
  let codexDerived: { accountId?: string; planType?: string; email?: string } = {};
  if (kind === 'codex') {
    codexDerived = extractCodexClaims(result.idToken ?? '', result.accessToken);
  }
  let antigravityProjectId: string | undefined;
  if (kind === 'antigravity') {
    try {
      // info project 重取同走该 provider 的代理（与刷新同链路，同被区域封锁时同步可达）
      antigravityProjectId = await fetchAntigravityProjectId(
        result.accessToken,
        refreshFetch,
      );
    } catch {
      /* project 重取失败不阻断写回（沿用旧 project） */
    }
  }
  const snapshot = readSnapshot();
  const providers = Array.isArray(snapshot.models?.providers)
    ? (snapshot.models.providers as ProviderRecord[])
    : [];
  const latestProvider = providers.find((p) => p.id === providerId);
  if (!latestProvider) {
    return;
  }
  // info apiKey 即消费字段（resolveIdeModelRuntimeConfig 读取），与 accessToken 同步更新
  latestProvider.apiKey = result.accessToken;
  if (kind === 'codex' && latestProvider.codexAuth && typeof latestProvider.codexAuth === 'object') {
    latestProvider.codexAuth = {
      ...latestProvider.codexAuth,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken ?? refreshToken,
      expiresAt: result.expiresAtMs,
      lastRefreshAt: now,
      disabled: false,
      ...(result.idToken ? { idToken: result.idToken } : {}),
      // info 派生字段仅在有值时覆盖（claims 缺失时保留旧值）
      ...(codexDerived.accountId ? { accountId: codexDerived.accountId } : {}),
      ...(codexDerived.planType ? { planType: codexDerived.planType } : {}),
      ...(codexDerived.email ? { email: codexDerived.email } : {}),
    };
  } else if (kind !== 'codex' && latestProvider.oauthAuth && typeof latestProvider.oauthAuth === 'object') {
    const previousAuth = latestProvider.oauthAuth as OauthAuthLike;
    // info refreshExpires 只允许缩短：登录未声明到期时不新造
    const mergedRefreshExpires = mergeRefreshExpiresAt(
      typeof previousAuth.refreshExpiresAtMs === 'number'
        ? previousAuth.refreshExpiresAtMs
        : latestTarget.refreshExpiresAtMs,
      result.refreshExpiresAtMs,
    );
    latestProvider.oauthAuth = {
      ...previousAuth,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken ?? refreshToken,
      expiresAt: result.expiresAtMs,
      lastRefreshAt: now,
      disabled: false,
      refreshBackoffUntil: 0,
      orgPolicyBlockUntil: 0,
      ...(mergedRefreshExpires !== undefined
        ? { refreshExpiresAtMs: mergedRefreshExpires }
        : {}),
      ...(antigravityProjectId ? { projectId: antigravityProjectId } : {}),
    };
  }
  // info 成功交换即清退退化退避内存态
  transientBackoff.delete(providerId);
  // info 租约已被他进程接管时放弃写回：避免用旧刷新结果覆盖新凭证
  if (!lease.isHeld()) {
    aiLogger.warn(`[ide-token] 刷新租约已失效，放弃写回: providerId=${providerId} kind=${kind}`);
    return;
  }
  // info 写回前剥离 mock 泄漏条目（独立实例内存缓存可能为污染态，防瞬态再污染）
  const { next: sanitized } = stripLeakedMockModels(snapshot as unknown as Record<string, unknown>);
  store.set(StoreStorageKey.IdeYunaSettingsStore, sanitized);
  aiLogger.info(`[ide-token] provider 凭证已刷新: providerId=${providerId} kind=${kind}`);
}

/** 跨进程串行刷新：先取租约；租约目录异常时退化为无租约刷新 */
async function refreshAndPersist(request: RefreshRequest): Promise<void> {
  const runTask = (lease: OAuthRefreshLeaseContext): Promise<void> =>
    refreshAndPersistLocked({ ...request, lease });
  const outcome = await runOAuthRefreshWithLease<void>({
    directory: resolveRefreshLeaseDir(),
    key: request.providerId,
    ttlMs: REFRESH_LEASE_TTL_MS,
    waitMs: REFRESH_LEASE_WAIT_MS,
    task: runTask,
  });
  if (outcome.status === 'executed') return;
  if (outcome.reason === 'busy') {
    aiLogger.info(
      `[ide-token] 跨进程刷新租约被占用，沿用他进程结果: providerId=${request.providerId} kind=${request.kind}`,
    );
    return;
  }
  // info 租约目录不可用不阻断刷新，退化为无租约执行，避免凭证过期死亡
  aiLogger.warn(`[ide-token] 刷新租约不可用，退化执行: providerId=${request.providerId}`);
  await runTask({ isHeld: () => true });
}

/**
 * 刷新失败落 block 生命周期（CAS 于刷新的 refresh token）：
 * dead-grant 禁用、组织策略 7 天隔离、revoked 清 access、瞬时 5 分钟退避。
 */
async function handleRefreshFailure(input: {
  providerId: string;
  kind: OauthKind;
  refreshToken: string;
  error: unknown;
  lease: OAuthRefreshLeaseContext;
}): Promise<void> {
  const { providerId, kind, refreshToken, error, lease } = input;
  const structured = error instanceof ProviderTokenRefreshError ? error : undefined;
  const message = error instanceof Error ? error.message : String(error);
  const decision = resolveOAuthRefreshBlock({
    status: structured?.status,
    code: structured?.code,
    description: structured?.description,
    message,
    deadGrant: structured?.definitive === true,
    revoked: structured?.revoked === true,
    orgPolicy: structured?.orgPolicyBlocked === true,
  });
  const reason = `providerId=${providerId} kind=${kind} scope=${decision.scope}`;
  if (decision.scope === 'none') {
    aiLogger.warn(`[ide-token] 凭证刷新失败（不阻断）: ${reason}`);
    return;
  }
  // info 租约失效时不覆盖他进程写入的凭证
  if (!lease.isHeld()) {
    aiLogger.warn(`[ide-token] 刷新租约已失效，放弃失败落盘: ${reason}`);
    return;
  }
  const snapshot = readSnapshot();
  const providers = Array.isArray(snapshot.models?.providers)
    ? (snapshot.models.providers as ProviderRecord[])
    : [];
  const latest = providers.find((entry) => entry.id === providerId);
  if (!latest) return;
  const now = Date.now();
  if (kind === 'codex') {
    const auth = latest.codexAuth;
    // info 仅当 refresh token 未被对端轮换时执行 CAS 失败处置
    if (!auth || typeof auth !== 'object' || auth.refreshToken !== refreshToken) return;
    if (decision.disableCredential) {
      latest.apiKey = '';
      latest.codexAuth = { ...auth, accessToken: '', refreshToken: '', expiresAt: 0, disabled: true };
    }
  } else {
    const auth = latest.oauthAuth;
    if (!auth || typeof auth !== 'object' || auth.refreshToken !== refreshToken) return;
    if (decision.disableCredential) {
      latest.apiKey = '';
      latest.oauthAuth = {
        ...auth,
        accessToken: '',
        refreshToken: '',
        expiresAt: 0,
        disabled: true,
        disabledAt: now,
        disabledReason: message.slice(0, 200),
      };
    } else if (decision.scope === 'oauth-org-policy') {
      latest.oauthAuth = { ...auth, orgPolicyBlockUntil: now + (decision.blockMs ?? 0) };
    } else {
      latest.oauthAuth = {
        ...auth,
        refreshBackoffUntil: now + (decision.blockMs ?? 0),
        lastRefreshFailureAt: now,
        // info 被拒 access 过期置为过去，下一轮入口主动 auth-recovery（不使用被拒 token）
        ...(decision.dropAccessToken ? { accessToken: '', expiresAt: now - 1 } : {}),
      };
      if (decision.dropAccessToken) latest.apiKey = '';
    }
  }
  transientBackoff.set(providerId, now + (decision.blockMs ?? 0));
  const { next: sanitized } = stripLeakedMockModels(snapshot as unknown as Record<string, unknown>);
  store.set(StoreStorageKey.IdeYunaSettingsStore, sanitized);
  aiLogger.warn(`[ide-token] 凭证刷新失败已落盘: ${reason}`);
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
    // info 禁用/隔离/退避中的凭据不发起刷新
    if (
      isOAuthCredentialBlocked(provider) ||
      (transientBackoff.get(provider.id) ?? 0) > Date.now()
    ) {
      return;
    }
    const target = extractRefreshTarget(provider);
    // info 分通道提前量判定（长有效期 token 提前多天续期，避免临期窗口错过）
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
    const task = refreshAndPersist({
      providerId: provider.id as string,
      kind: target.kind,
      refreshToken: target.refreshToken,
      ...(target.organizationId ? { organizationId: target.organizationId } : {}),
      ...(target.refreshExpiresAtMs !== undefined
        ? { refreshExpiresAtMs: target.refreshExpiresAtMs }
        : {}),
    })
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
    // info 刷新链路任何异常都兜底对话层
    aiLogger.warn(`[ide-token] 凭证刷新服务异常: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * 立即刷新指定 provider 的 OAuth access token（401 原地刷新入口）
 *
 * @param providerId provider 标识
 * @returns 刷新后的 apiKey；无 OAuth 凭据或失败返回 null
 */
export async function refreshIdeProviderTokenNow(
  providerId: string,
): Promise<string | null> {
  const snapshot = readSnapshot();
  const providers = Array.isArray(snapshot.models?.providers)
    ? (snapshot.models.providers as ProviderRecord[])
    : [];
  const provider = providers.find((entry) => entry.id === providerId);
  if (!provider) {
    return null;
  }
  // info 停用 provider 不刷新凭证（401 原地刷新入口）
  assertProviderEnabled(providerId, [
    typeof provider.paradigm === 'string' ? provider.paradigm : '',
  ]);
  // info 已禁用/组织隔离的凭据不再强制刷新（auth-recovery 不得绕过隔离）
  if (isOAuthCredentialBlocked(provider, { ignoreBackoff: true })) {
    return null;
  }
  const target = extractRefreshTarget(provider);
  if (!target) {
    return null;
  }
  const existing = inflight.get(providerId);
  if (existing) {
    await existing;
  } else {
    const task = refreshAndPersist({
      providerId,
      kind: target.kind,
      refreshToken: target.refreshToken,
      force: true,
      ...(target.organizationId ? { organizationId: target.organizationId } : {}),
      ...(target.refreshExpiresAtMs !== undefined
        ? { refreshExpiresAtMs: target.refreshExpiresAtMs }
        : {}),
    }).finally(() => {
      inflight.delete(providerId);
    });
    inflight.set(providerId, task);
    await task;
  }
  const latest = readSnapshot().models?.providers;
  const refreshed = Array.isArray(latest)
    ? (latest as ProviderRecord[]).find((entry) => entry.id === providerId)
    : undefined;
  return typeof refreshed?.apiKey === 'string' && refreshed.apiKey.trim()
    ? refreshed.apiKey
    : null;
}

// info 注册核心层 401 原地刷新钩子（通配：按实际 providerId 即时定位 OAuth 凭据）
registerAccessTokenRefreshHandler('*', (providerId) =>
  refreshIdeProviderTokenNow(providerId),
);
