/**
 * providerTokenRefreshCore — OAuth provider token 刷新纯逻辑（可注入 fetch，无 Electron 依赖）
 *
 * 三通道刷新端点（与各登录流程同口径）：
 * - codex：https://auth.openai.com/oauth/token（form；access/refresh 轮换）
 * - claude：https://platform.claude.com/v1/oauth/token（JSON；refresh 每次轮换）
 * - antigravity：https://oauth2.googleapis.com/token（form；refresh 不轮换）
 */

/** 过期判定提前量（到期前 5 分钟触发刷新） */
export const TOKEN_REFRESH_MARGIN_MS = 300_000;

/** Claude 刷新请求的 scope 集合（登录专属 org:create_api_key 不参与刷新） */
export const CLAUDE_OAUTH_REFRESH_SCOPES = [
  'user:profile',
  'user:inference',
  'user:sessions:claude_code',
  'user:mcp_servers',
  'user:file_upload',
  'user:plugins',
] as const;

/** Claude 续期窗口（与 Claude Code 一致：服务端过期前 5 分钟续期） */
export const CLAUDE_REFRESH_WINDOW_MS = 300_000;

/** 1 年期登录的 expires_in（仅窄 scope 组合可申请） */
export const CLAUDE_LONG_LIVED_TOKEN_EXPIRES_IN = 31_536_000;

/** Claude 刷新请求签名头（Claude Code 经 axios 默认头发起） */
const CLAUDE_REFRESH_HEADERS: Record<string, string> = {
  Accept: 'application/json, text/plain, */*',
  'User-Agent': 'axios/1.15.2',
  'Content-Type': 'application/json',
};

import { ProviderTokenRefreshError } from './providerTokenRefreshErrorCore';

export { ProviderTokenRefreshError } from './providerTokenRefreshErrorCore';

/** 刷新结果 */
export interface ProviderTokenRefreshResult {
  accessToken: string;
  /** 端点轮换时返回新 refresh_token（Google 不轮换则缺省） */
  refreshToken?: string;
  /** epoch ms */
  expiresAtMs: number;
  /** 刷新令牌自身的到期时间（服务端返回 refresh_token_expires_in 时） */
  refreshExpiresAtMs?: number;
  /** codex 可能返回新 id_token */
  idToken?: string;
}

/** 通用 token 端点响应 */
interface TokenEndpointResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_token_expires_in?: number;
  id_token?: string;
}

/** token 端点拒绝响应（RFC 6749 §5.2） */
interface TokenEndpointErrorBody {
  error?: unknown;
  error_description?: unknown;
}

/**
 * 过期判定（expiresAt 非法/缺省视为未到期——无过期时间的凭证不主动刷新）
 */
export function isTokenExpiring(
  expiresAt: unknown,
  now: number,
  marginMs: number = TOKEN_REFRESH_MARGIN_MS,
): boolean {
  return (
    typeof expiresAt === 'number' &&
    Number.isFinite(expiresAt) &&
    expiresAt > 0 &&
    expiresAt - now <= marginMs
  );
}

/**
 * 合并刷新令牌到期时间：只允许缩短，且登录未声明到期时不新造。
 * @param current 存储的 refreshExpiresAtMs
 * @param next 本次响应给出的 refreshExpiresAtMs
 */
export function mergeRefreshExpiresAt(
  current: number | undefined,
  next: number | undefined,
): number | undefined {
  if (current === undefined) return undefined;
  if (next === undefined) return current;
  return Math.min(current, next);
}

/** 宽松 fetch 形态（兼容 Electron net.fetch 包装——其缺 preconnect 属性，不满足完整 typeof fetch） */
type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** 从 token 端点错误响应解析 RFC 6749 错误码与描述 */
function parseTokenErrorBody(text: string): { code?: string; description?: string } {
  try {
    const body = JSON.parse(text) as TokenEndpointErrorBody;
    const code = typeof body.error === 'string' ? body.error : undefined;
    const description = typeof body.error_description === 'string' ? body.error_description : undefined;
    return {
      ...(code ? { code } : {}),
      ...(description ? { description } : {}),
    };
  } catch {
    return {};
  }
}

/** 发起刷新请求并解析响应（非 2xx/字段缺失抛结构化错误） */
async function postTokenRequest(
  url: string,
  init: { headers: Record<string, string>; body: string },
  fetchImpl: FetchLike,
): Promise<ProviderTokenRefreshResult> {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: init.headers,
    body: init.body,
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    const parsed = parseTokenErrorBody(text);
    throw new ProviderTokenRefreshError({
      message: `token 刷新失败 (${response.status}): ${text}`,
      status: response.status,
      ...parsed,
      text,
    });
  }
  const json = (await response.json()) as TokenEndpointResponse;
  if (!json.access_token || typeof json.expires_in !== 'number') {
    throw new Error('token 刷新响应字段缺失');
  }
  const refreshExpiresAtMs =
    typeof json.refresh_token_expires_in === 'number' &&
    Number.isFinite(json.refresh_token_expires_in) &&
    json.refresh_token_expires_in > 0
      ? Date.now() + json.refresh_token_expires_in * 1000
      : undefined;
  return {
    accessToken: json.access_token,
    ...(typeof json.refresh_token === 'string' && json.refresh_token
      ? { refreshToken: json.refresh_token }
      : {}),
    expiresAtMs: Date.now() + json.expires_in * 1000,
    ...(refreshExpiresAtMs !== undefined ? { refreshExpiresAtMs } : {}),
    ...(typeof json.id_token === 'string' && json.id_token ? { idToken: json.id_token } : {}),
  };
}

/**
 * codex token 刷新（client_id 与宿主 openai-codex-oauth 同口径，CLI 公开值）
 */
export async function refreshCodexToken(
  refreshToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<ProviderTokenRefreshResult> {
  return postTokenRequest(
    'https://auth.openai.com/oauth/token',
    {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: 'app_EMoamEEZ73f0CkXaXp7hrann',
        refresh_token: refreshToken,
      }).toString(),
    },
    fetchImpl,
  );
}

/** Claude 刷新附加参数 */
export interface ClaudeRefreshOptions {
  /** 登录时绑定的组织标识（有值才随刷新发送） */
  organizationId?: string;
}

/**
 * claude token 刷新（client_id 与 claudeOauth 同域；JSON 请求体 + 六项 scope）。
 * 400 invalid_scope 时按 RFC 6749 §6 去掉 scope 重试一次（旧授权未持有新 scope）。
 */
export async function refreshClaudeToken(
  refreshToken: string,
  fetchImpl: FetchLike = fetch,
  options: ClaudeRefreshOptions = {},
): Promise<ProviderTokenRefreshResult> {
  const organizationId = options.organizationId?.trim();
  const exchange = (scope: string | undefined): Promise<ProviderTokenRefreshResult> =>
    postTokenRequest(
      'https://platform.claude.com/v1/oauth/token',
      {
        headers: CLAUDE_REFRESH_HEADERS,
        body: JSON.stringify({
          grant_type: 'refresh_token',
          client_id: '9d1c250a-e61b-44d9-88ed-5944d1962f5e',
          refresh_token: refreshToken,
          ...(scope ? { scope } : {}),
          ...(organizationId ? { organization_id: organizationId } : {}),
        }),
      },
      fetchImpl,
    );
  try {
    return await exchange(CLAUDE_OAUTH_REFRESH_SCOPES.join(' '));
  } catch (error) {
    if (error instanceof ProviderTokenRefreshError && error.invalidScope) {
      return exchange(undefined);
    }
    throw error;
  }
}

/**
 * antigravity token 刷新（client credentials 与 antigravityOauth 同口径，CLI 内置 base64 对）
 */
export async function refreshAntigravityToken(
  refreshToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<ProviderTokenRefreshResult> {
  const clientId = Buffer.from(
    'Njc4NzA2NzMzOTQyLXI0MnVxOGlwNzA4c2UyYWJqZ3V0bzN0c3R0dTJ1c3M0YXQuYXBwcy5nb29nbGV1c2VyY29udGVudC5jb20=',
    'base64',
  ).toString('utf8');
  const clientSecret = Buffer.from(
    'R09DU1BYLWlFd1oySHM2UmxzU01wOG1kb09kczhCbEhxYw==',
    'base64',
  ).toString('utf8');
  return postTokenRequest(
    'https://oauth2.googleapis.com/token',
    {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
      }).toString(),
    },
    fetchImpl,
  );
}
