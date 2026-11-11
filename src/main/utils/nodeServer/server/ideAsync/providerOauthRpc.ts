/**
 * providerOauthRpc — IDE Provider OAuth 登录 RPC（/ide/provider-oauth/rpc）
 *
 * 承载 settings:runProviderOAuthLogin / settings:cancelProviderOAuthLogin 两通道：
 * - codex：复用宿主 loginOpenAICodexOAuth（PKCE + 本地 1455 回调）→ 组装 CodexAuthRecord
 *   → 写入 providers 数组（codexAuth + apiKey=access token）→ 返回新 providers/entries
 * - claude/antigravity：PKCE + 本地回调服务器，全流程与 codex 同构（见 claudeOauth/antigravityOauth）
 * 登录成功后渲染层整体覆盖模型配置（onChangeModelProviders/onChangeModelEntries）。
 * 模型发现：登录收尾按 provider 种类发现模型列表（codex 按 plan 静态表/claude 静态表/
 * antigravity fetchAvailableModels 动态发现 + loadCodeAssist 用量摘要），见 providerOAuthDiscovery.ts。
 */
import { shell } from 'electron';
import type { LogicFuncProps } from '../../router';
import { loginOpenAICodexOAuth } from '../../../openclaw/utils/openai-codex-oauth';
import {
  oauthKindProviderKey,
  resolveIdeProviderFetch,
} from '../../../aiRuntime/ide/chat/ideProviderProxyStore';
import {
  CLAUDE_OAUTH_MODELS,
  codexOAuthModelsForPlan,
  discoverModelsForOAuthKind,
  fetchUsageSummaryForOAuthKind,
  type ProviderOAuthDiscoveredModel,
} from '../../../aiRuntime/ide/chat/providerOAuthDiscovery';
import { computeDefaultModel } from './providerOauthDefaultModel';
import { guardProviderLogin } from './providerLoginPolicyGate';
import {
  buildClaudeAuthorizeFlow,
  exchangeClaudeCode,
  fetchClaudeEmail,
  startClaudeLocalServer,
} from './claudeOauth';
import {
  buildAntigravityAuthorizeFlow,
  exchangeAntigravityCode,
  fetchAntigravityEmail,
  fetchAntigravityProjectId,
  startAntigravityLocalServer,
} from './antigravityOauth';

/** 渲染层 oauthAuth 宽松形状（provider 字段判别用） */
interface OauthAuthLike {
  provider?: unknown;
  [key: string]: unknown;
}

/** 渲染层 UserLlmProvider 宽松形状（写回所需字段） */
interface ProviderLike {
  id?: unknown;
  displayName?: unknown;
  paradigm?: unknown;
  apiKey?: unknown;
  baseURL?: unknown;
  proxyUrl?: unknown;
  codexAuth?: unknown;
  oauthAuth?: OauthAuthLike;
  [key: string]: unknown;
}

/** 渲染层 UserModelEntry 宽松形状 */
interface ModelEntryLike {
  id?: unknown;
  providerId?: unknown;
  displayName?: unknown;
  requestName?: unknown;
  [key: string]: unknown;
}

export type IdeProviderOauthRpcReq = {
  action?: string;
  payload?: Record<string, unknown>;
};

export type IdeProviderOauthRpcResp = {
  ok: boolean;
  error?: string;
  message?: string;
  [key: string]: unknown;
};

/**
 * 解析 OAuth 通道的有效代理 fetch（登录交换/邮箱拉取/模型发现/用量探测统一入口）：
 * 优先按 oauth kind 命中已有 provider 的代理覆盖（重登录场景），否则回退全局代理；
 * 未启用代理返回 globalThis.fetch（裸 fetch 默认链）。
 */
async function resolveOauthKindFetch(
  providers: ProviderLike[],
  kind: 'codex' | 'claude' | 'antigravity',
): Promise<typeof globalThis.fetch> {
  const target = providers.find((p) => p.oauthAuth?.provider === kind);
  // info env 键段：已有记录取其 paradigm，首登（无记录）按通道派生同空间键
  const providerKey =
    typeof target?.paradigm === 'string' && target.paradigm.trim()
      ? target.paradigm.trim()
      : oauthKindProviderKey(kind);
  return resolveIdeProviderFetch(target?.proxy, globalThis.fetch, providerKey);
}

/** 收集登录策略别名：已有同通道 provider 记录 id（策略可按账户 id 配置） */
function collectLoginPolicyAliases(
  providers: ProviderLike[],
  kind: 'codex' | 'claude' | 'antigravity',
): string[] {
  const aliases: string[] = [];
  for (const provider of providers) {
    const isSameKind =
      kind === 'codex'
        ? Boolean(provider.codexAuth) || provider.oauthAuth?.provider === 'codex'
        : provider.oauthAuth?.provider === kind;
    if (isSameKind && typeof provider.id === 'string' && provider.id.trim()) {
      aliases.push(provider.id.trim());
    }
  }
  return aliases;
}

type Props = LogicFuncProps<IdeProviderOauthRpcReq, IdeProviderOauthRpcResp>;

/** 进行中的登录会话（同一时刻仅一个；cancel 置位） */
let cancelRequested = false;

/** 活跃登录序号（新登录开始即递增，旧登录探针立即失效，换代取消语义） */
let activeLoginSeq = 0;

/** 构造当前登录的取消探针（用户主动取消或新登录开启时终止等待） */
function createAbortProbe(seq: number): () => boolean {
  return () => cancelRequested || seq !== activeLoginSeq;
}

/** 解析 JWT payload（id_token / access_token 通用；失败返回 null） */
function decodeJwtPayload(token: string): Record<string, unknown> | null {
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

/** 从 id_token/access_token 提取账户信息（accountId/planType/email） */
function extractAccountInfo(idToken: string, accessToken: string): {
  accountId?: string;
  planType?: string;
  email?: string;
} {
  const claims =
    (decodeJwtPayload(idToken) as Record<string, unknown> | null) ??
    (decodeJwtPayload(accessToken) as Record<string, unknown> | null);
  if (!claims) {
    return {};
  }
  // info codex 把账户 claim 放在 https://api.openai.com/auth 路径下
  const auth = (claims['https://api.openai.com/auth'] ?? {}) as Record<string, unknown>;
  const accountId =
    typeof auth.chatgpt_account_id === 'string' ? auth.chatgpt_account_id : undefined;
  const planType = typeof auth.chatgpt_plan_type === 'string' ? auth.chatgpt_plan_type : undefined;
  const email = typeof claims.email === 'string' ? claims.email : undefined;
  return {
    ...(accountId ? { accountId } : {}),
    ...(planType ? { planType } : {}),
    ...(email ? { email } : {}),
  };
}

/** 组装 codex 登录后的 CodexAuthRecord 形状（与渲染层 modelCatalog.ts 一致） */
function buildCodexAuth(credentials: {
  access: string;
  refresh: string;
  expires: number;
  accountId: string;
  email?: string;
  idToken?: string;
}): Record<string, unknown> {
  // info idToken 优先参与账户信息推导（planType 缺失时 claims 兜底）
  const info = extractAccountInfo(credentials.idToken ?? '', credentials.access);
  return {
    idToken: credentials.idToken ?? '',
    accessToken: credentials.access,
    refreshToken: credentials.refresh,
    expiresAt: credentials.expires,
    lastRefreshAt: Date.now(),
    accountId: credentials.accountId || info.accountId,
    planType: info.planType,
  };
}

/** 确保 providers 中存在 codex 登录 provider（无则创建；有则覆盖凭证） */
function upsertCodexProvider(
  providers: ProviderLike[],
  codexAuth: Record<string, unknown>,
  email: string,
): ProviderLike[] {
  const idx = providers.findIndex((p) => p.codexAuth || p.oauthAuth?.provider === 'codex');
  const displayName = email ? `Codex (${email})` : 'Codex';
  if (idx >= 0) {
    return providers.map((p, i) =>
      i === idx
        ? { ...p, displayName, codexAuth, apiKey: String(codexAuth.accessToken ?? '') }
        : p,
    );
  }
  return [
    ...providers,
    {
      id: `codex-${Date.now()}`,
      displayName,
      paradigm: 'openai-compatible',
      codexAuth,
      apiKey: String(codexAuth.accessToken ?? ''),
    },
  ];
}

/** 确保 codex provider 至少有一个模型条目（按 plan 全表写入；已有则不重复创建） */
function ensureCodexModelEntry(
  entries: ModelEntryLike[],
  codexProviderId: string,
  planType?: string,
): ModelEntryLike[] {
  const exists = entries.some((e) => e.providerId === codexProviderId);
  if (exists) {
    return entries;
  }
  const discovered = codexOAuthModelsForPlan(planType);
  // plan 表意外为空时回落原硬编码模型
  const models = discovered.length
    ? discovered
    : [{ id: 'gpt-5.1-codex', displayName: 'gpt-5.1-codex' }];
  const baseId = Date.now();
  return [
    ...entries,
    ...models.map((model, i) => ({
      id: `codex-model-${baseId}-${i}`,
      providerId: codexProviderId,
      displayName: model.displayName,
      requestName: model.id,
    })),
  ];
}

/** /ide/provider-oauth/rpc 入口 */
export default async function (props: Props): Promise<IdeProviderOauthRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  const payload = (body.payload ?? {}) as Record<string, unknown>;

  switch (action) {
    // info 取消进行中的登录（UI 超时/用户点取消时调用）
    case 'settings:cancelProviderOAuthLogin': {
      cancelRequested = true;
      return { ok: true };
    }

    // info 发起 provider OAuth 登录（codex/claude/antigravity 三通道）
    case 'settings:runProviderOAuthLogin': {
      const provider = String(payload.provider ?? '');
      // info 登录前策略门：停用直接拒绝；配置登录风险时必须显式确认后才发起 OAuth
      if (provider === 'codex' || provider === 'claude' || provider === 'antigravity') {
        const providers = Array.isArray(payload.providers) ? (payload.providers as ProviderLike[]) : [];
        const guard = guardProviderLogin({
          providerId: provider,
          aliases: collectLoginPolicyAliases(providers, provider),
          confirmed: payload.loginWarningConfirmed === true,
        });
        if (!guard.ok) {
          return {
            ok: false,
            error: guard.error,
            message: guard.message,
            ...(guard.loginWarning ? { loginWarning: guard.loginWarning } : {}),
          };
        }
      }
      if (provider === 'codex') {
        return runCodexLogin(payload);
      }
      if (provider === 'claude') {
        return runClaudeLogin(payload);
      }
      if (provider === 'antigravity') {
        return runAntigravityLogin(payload);
      }
      return { ok: false, error: 'unknown-provider', message: `未知 provider：${provider}` };
    }

    default:
      return { ok: false, error: 'invalid-action' };
  }
}

/** codex 登录：宿主函数 + CodexAuthRecord 组装 */
async function runCodexLogin(payload: Record<string, unknown>): Promise<IdeProviderOauthRpcResp> {
  const providers = Array.isArray(payload.providers) ? (payload.providers as ProviderLike[]) : [];
  const entries = Array.isArray(payload.entries) ? (payload.entries as ModelEntryLike[]) : [];
  cancelRequested = false;
  const seq = ++activeLoginSeq;

  try {
    // info codex token 交换同走该通道代理（重登录时命中 provider 覆盖，首登回退全局）
    const tokenFetch = await resolveOauthKindFetch(providers, 'codex');
    const credentials = await loginOpenAICodexOAuth({
      openUrl: async (url) => {
        await shell.openExternal(url);
      },
      // info 透传 UI 超时（默认 30s，回调等待由 UI 等待一致）
      callbackTimeoutMs:
        typeof payload.timeoutMs === 'number' && Number.isFinite(payload.timeoutMs)
          ? Math.max(30_000, payload.timeoutMs)
          : undefined,
      shouldAbort: createAbortProbe(seq),
      tokenFetch,
    });
    if (createAbortProbe(seq)()) {
      return { ok: false, error: 'cancelled' };
    }

    const codexAuth = buildCodexAuth(credentials);
    const email = credentials.email ?? '';
    const nextProviders = upsertCodexProvider(providers, codexAuth, email);
    const codexProviderId = String(
      nextProviders.find((p) => p.codexAuth)?.id ?? '',
    );
    // codexAuth 为宽松 Record，取值时收窄类型
    const planType = typeof codexAuth.planType === 'string' ? codexAuth.planType : undefined;
    const accountId = typeof codexAuth.accountId === 'string' ? codexAuth.accountId : undefined;
    const nextEntries = ensureCodexModelEntry(entries, codexProviderId, planType);
    // 渲染层 SettingsPage oauthAuth 分支所需（与 claude/antigravity 同构）
    const oauthAuth = {
      provider: 'codex' as const,
      accessToken: codexAuth.accessToken,
      expiresAt: codexAuth.expiresAt,
      ...(accountId ? { accountId } : {}),
      ...(planType ? { planType } : {}),
      ...(email ? { email } : {}),
    };

    // info 登录后自动选中偏好默认模型（已有默认则不覆盖）
    const defaultModel = computeDefaultModel({
      kind: 'codex',
      currentDefault: payload.defaultModel,
      providerId: codexProviderId,
      entries: nextEntries,
    });

    return {
      ok: true,
      providers: nextProviders,
      entries: nextEntries,
      oauthAuth,
      accountId: codexAuth.accountId,
      planType: codexAuth.planType,
      email,
      ...(defaultModel ? { defaultModel } : {}),
      modelCount: nextEntries.filter((e) => e.providerId === codexProviderId).length,
    };
  } catch (err) {
    return {
      ok: false,
      error: 'oauth-failed',
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

/** claude 登录：PKCE 授权 → token → profile → oauthAuth 写回 */
async function runClaudeLogin(payload: Record<string, unknown>): Promise<IdeProviderOauthRpcResp> {
  const providers = Array.isArray(payload.providers) ? (payload.providers as ProviderLike[]) : [];
  const entries = Array.isArray(payload.entries) ? (payload.entries as ModelEntryLike[]) : [];
  cancelRequested = false;
  const seq = ++activeLoginSeq;

  try {
    const flow = buildClaudeAuthorizeFlow();
    const server = await startClaudeLocalServer(flow.state);
    try {
      await shell.openExternal(flow.url);
      // info 硬取消探针透传（cancel 闭包立即 settle 语义）：取消/换代时立即停止等待
      const probe = createAbortProbe(seq);
      const code = server ? (await server.waitForCode(300_000, probe))?.code : undefined;
      if (probe()) {
        return { ok: false, error: 'cancelled' };
      }
      if (!code) {
        return { ok: false, error: 'callback-timeout', message: 'Claude 授权超时（5 分钟）未收到回调' };
      }
      // info 登录交换与邮箱拉取同走该通道代理（区域封锁时授权端点同样受限）
      const loginFetch = await resolveOauthKindFetch(providers, 'claude');
      const token = await exchangeClaudeCode(
        { code, verifier: flow.verifier, state: flow.state },
        loginFetch,
      );
      const email = await fetchClaudeEmail(token.accessToken, loginFetch);
      return await finishOauthLogin(providers, entries, 'claude', payload, {
        accessToken: token.accessToken,
        refreshToken: token.refreshToken,
        expiresAtMs: token.expiresAtMs,
        email,
      });
    } finally {
      server?.close();
    }
  } catch (err) {
    return {
      ok: false,
      error: 'oauth-failed',
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

/** antigravity 登录：Google PKCE → token → email/projectId → oauthAuth 写回 */
async function runAntigravityLogin(payload: Record<string, unknown>): Promise<IdeProviderOauthRpcResp> {
  const providers = Array.isArray(payload.providers) ? (payload.providers as ProviderLike[]) : [];
  const entries = Array.isArray(payload.entries) ? (payload.entries as ModelEntryLike[]) : [];
  cancelRequested = false;
  const seq = ++activeLoginSeq;

  try {
    const flow = buildAntigravityAuthorizeFlow();
    const server = await startAntigravityLocalServer(flow.state);
    try {
      await shell.openExternal(flow.url);
      // info 硬取消探针透传（cancel 闭包立即 settle 语义）：取消/换代时立即停止等待
      const probe = createAbortProbe(seq);
      const code = server ? (await server.waitForCode(300_000, probe))?.code : undefined;
      if (probe()) {
        return { ok: false, error: 'cancelled' };
      }
      if (!code) {
        return { ok: false, error: 'callback-timeout', message: 'Antigravity 授权超时（5 分钟）未收到回调' };
      }
      // info 登录交换/邮箱/projectId 拉取同走该通道代理
      const loginFetch = await resolveOauthKindFetch(providers, 'antigravity');
      const token = await exchangeAntigravityCode(
        { code, verifier: flow.verifier },
        loginFetch,
      );
      const email = await fetchAntigravityEmail(token.accessToken, loginFetch);
      const projectId = await fetchAntigravityProjectId(token.accessToken, loginFetch);
      return await finishOauthLogin(providers, entries, 'antigravity', payload, {
        accessToken: token.accessToken,
        refreshToken: token.refreshToken,
        expiresAtMs: token.expiresAtMs,
        email,
        projectId,
      });
    } finally {
      server?.close();
    }
  } catch (err) {
    return {
      ok: false,
      error: 'oauth-failed',
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

/** 统一收尾：oauthAuth provider upsert + 模型发现全表写入 + 响应组装 */
async function finishOauthLogin(
  providers: ProviderLike[],
  entries: ModelEntryLike[],
  kind: 'claude' | 'antigravity',
  payload: Record<string, unknown>,
  credentials: {
    accessToken: string;
    refreshToken: string;
    expiresAtMs: number;
    email?: string;
    projectId?: string;
  },
): Promise<IdeProviderOauthRpcResp> {
  const oauthAuth: Record<string, unknown> = {
    provider: kind,
    accessToken: credentials.accessToken,
    refreshToken: credentials.refreshToken,
    expiresAt: credentials.expiresAtMs,
    lastRefreshAt: Date.now(),
    ...(credentials.email ? { email: credentials.email } : {}),
    ...(credentials.projectId ? { projectId: credentials.projectId } : {}),
  };
  const displayName = credentials.email ? `${kind} (${credentials.email})` : kind;
  const idx = providers.findIndex((p) => p.oauthAuth?.provider === kind);
  const nextProviders =
    idx >= 0
      ? providers.map((p, i) =>
          i === idx ? { ...p, displayName, oauthAuth, apiKey: credentials.accessToken } : p,
        )
      : [
          ...providers,
          {
            id: `${kind}-${Date.now()}`,
            displayName,
            paradigm: kind === 'claude' ? 'anthropic' : 'gemini',
            oauthAuth,
            apiKey: credentials.accessToken,
          },
        ];
  const providerId = String(nextProviders.find((p) => p.oauthAuth?.provider === kind)?.id ?? '');

  // 模型发现：claude 用静态全表，antigravity 走 API（失败回落 gemini-3-pro 单项）
  // info 发现与用量探测同走该通道代理（与登录交换同链路；裸 fetch 默认链兜底）
  const discoveryFetch =
    kind === 'claude'
      ? globalThis.fetch
      : await resolveOauthKindFetch(nextProviders, kind);
  let discoveredModels: ProviderOAuthDiscoveredModel[];
  if (kind === 'claude') {
    discoveredModels = CLAUDE_OAUTH_MODELS;
  } else {
    try {
      discoveredModels = await discoverModelsForOAuthKind(
        'antigravity',
        {
          accessToken: credentials.accessToken,
          projectId: credentials.projectId,
        },
        discoveryFetch,
      );
    } catch {
      discoveredModels = [{ id: 'gemini-3-pro', displayName: 'gemini-3-pro' }];
    }
    // 用量摘要查询失败不影响登录主流程
    try {
      const usage = await fetchUsageSummaryForOAuthKind(
        'antigravity',
        credentials.accessToken,
        discoveryFetch,
      );
      if (usage) {
        oauthAuth.usage = usage;
      }
    } catch {
      // 忽略用量查询失败
    }
  }
  const baseId = Date.now();
  const nextEntries = entries.some((e) => e.providerId === providerId)
    ? entries
    : [
        ...entries,
        ...discoveredModels.map((model, i) => ({
          id: `${kind}-model-${baseId}-${i}`,
          providerId,
          displayName: model.displayName,
          requestName: model.id,
        })),
      ];
  // info 登录后自动选中偏好默认模型（已有默认则不覆盖）
  const defaultModel = computeDefaultModel({
    kind,
    currentDefault: payload.defaultModel,
    providerId,
    entries: nextEntries,
  });
  return {
    ok: true,
    providers: nextProviders,
    entries: nextEntries,
    oauthAuth,
    email: credentials.email ?? '',
    projectId: credentials.projectId ?? '',
    ...(defaultModel ? { defaultModel } : {}),
    modelCount: nextEntries.filter((e) => e.providerId === providerId).length,
  };
}
