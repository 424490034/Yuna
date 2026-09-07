/**
 * providerOauthRpc — IDE Provider OAuth 登录 RPC（/ide/provider-oauth/rpc）
 *
 * 承载 settings:runProviderOAuthLogin / settings:cancelProviderOAuthLogin 两通道：
 * - codex：复用宿主 loginOpenAICodexOAuth（PKCE + 本地 1455 回调）→ 组装 CodexAuthRecord
 *   → 写入 providers 数组（codexAuth + apiKey=access token）→ 返回新 providers/entries
 * - claude/antigravity：PKCE + 本地回调服务器，全流程与 codex 同构（见 claudeOauth/antigravityOauth）
 * 登录成功后渲染层整体覆盖模型配置（onChangeModelProviders/onChangeModelEntries）。
 */
import { shell } from 'electron';
import type { LogicFuncProps } from '../../router';
import { loginOpenAICodexOAuth } from '../../../openclaw/utils/openai-codex-oauth';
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

type Props = LogicFuncProps<IdeProviderOauthRpcReq, IdeProviderOauthRpcResp>;

/** 进行中的登录会话（同一时刻仅一个；cancel 置位） */
let cancelRequested = false;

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

/** 组装 codex 登录后的 CodexAuthRecord 形状（与渲染层 modelCatalog.ts 对齐） */
function buildCodexAuth(credentials: {
  access: string;
  refresh: string;
  expires: number;
  accountId: string;
  email?: string;
}): Record<string, unknown> {
  const info = extractAccountInfo('', credentials.access);
  return {
    idToken: '',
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

/** 确保 codex provider 至少有一个模型条目（缺省 gpt-5.1-codex；已有则不重复创建） */
function ensureCodexModelEntry(entries: ModelEntryLike[], codexProviderId: string): ModelEntryLike[] {
  const exists = entries.some((e) => e.providerId === codexProviderId);
  if (exists) {
    return entries;
  }
  return [
    ...entries,
    {
      id: `codex-model-${Date.now()}`,
      providerId: codexProviderId,
      displayName: 'gpt-5.1-codex',
      requestName: 'gpt-5.1-codex',
    },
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

  try {
    const credentials = await loginOpenAICodexOAuth({
      openUrl: async (url) => {
        await shell.openExternal(url);
      },
    });
    if (cancelRequested) {
      return { ok: false, error: 'cancelled' };
    }

    const codexAuth = buildCodexAuth(credentials);
    const email = credentials.email ?? '';
    const nextProviders = upsertCodexProvider(providers, codexAuth, email);
    const codexProviderId = String(
      nextProviders.find((p) => p.codexAuth)?.id ?? '',
    );
    const nextEntries = ensureCodexModelEntry(entries, codexProviderId);

    return {
      ok: true,
      providers: nextProviders,
      entries: nextEntries,
      accountId: codexAuth.accountId,
      planType: codexAuth.planType,
      email,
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

  try {
    const flow = buildClaudeAuthorizeFlow();
    const server = await startClaudeLocalServer(flow.state);
    try {
      await shell.openExternal(flow.url);
      const code = server ? (await server.waitForCode(300_000))?.code : undefined;
      if (cancelRequested) {
        return { ok: false, error: 'cancelled' };
      }
      if (!code) {
        return { ok: false, error: 'callback-timeout', message: 'Claude 授权超时（5 分钟）未收到回调' };
      }
      const token = await exchangeClaudeCode({ code, verifier: flow.verifier, state: flow.state });
      const email = await fetchClaudeEmail(token.accessToken);
      return finishOauthLogin(providers, entries, 'claude', {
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

  try {
    const flow = buildAntigravityAuthorizeFlow();
    const server = await startAntigravityLocalServer(flow.state);
    try {
      await shell.openExternal(flow.url);
      const code = server ? (await server.waitForCode(300_000))?.code : undefined;
      if (cancelRequested) {
        return { ok: false, error: 'cancelled' };
      }
      if (!code) {
        return { ok: false, error: 'callback-timeout', message: 'Antigravity 授权超时（5 分钟）未收到回调' };
      }
      const token = await exchangeAntigravityCode({ code, verifier: flow.verifier });
      const email = await fetchAntigravityEmail(token.accessToken);
      const projectId = await fetchAntigravityProjectId(token.accessToken);
      return finishOauthLogin(providers, entries, 'antigravity', {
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

/** 统一收尾：oauthAuth provider upsert + 模型条目预置 + 响应组装 */
function finishOauthLogin(
  providers: ProviderLike[],
  entries: ModelEntryLike[],
  kind: 'claude' | 'antigravity',
  credentials: {
    accessToken: string;
    refreshToken: string;
    expiresAtMs: number;
    email?: string;
    projectId?: string;
  },
): IdeProviderOauthRpcResp {
  const oauthAuth = {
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
  const defaultModel = kind === 'claude' ? 'claude-sonnet-4-5' : 'gemini-3-pro';
  const nextEntries = entries.some((e) => e.providerId === providerId)
    ? entries
    : [
        ...entries,
        {
          id: `${kind}-model-${Date.now()}`,
          providerId,
          displayName: defaultModel,
          requestName: defaultModel,
        },
      ];
  return {
    ok: true,
    providers: nextProviders,
    entries: nextEntries,
    email: credentials.email ?? '',
    projectId: credentials.projectId ?? '',
    modelCount: nextEntries.filter((e) => e.providerId === providerId).length,
  };
}
