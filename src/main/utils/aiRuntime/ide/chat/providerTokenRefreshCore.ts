/**
 * providerTokenRefreshCore — OAuth provider token 刷新纯逻辑（可注入 fetch，无 Electron 依赖）
 *
 * 三通道刷新端点（与各登录流程同源）：
 * - codex：https://auth.openai.com/oauth/token（form；access/refresh 轮换）
 * - claude：https://platform.claude.com/v1/oauth/token（JSON；refresh 每次轮换）
 * - antigravity：https://oauth2.googleapis.com/token（form；refresh 不轮换）
 */

/** 过期判定提前量（到期前 5 分钟触发刷新） */
export const TOKEN_REFRESH_MARGIN_MS = 300_000;

/** 刷新结果 */
export interface ProviderTokenRefreshResult {
  accessToken: string;
  /** 端点轮换时返回新 refresh_token（Google 不轮换则缺省） */
  refreshToken?: string;
  /** epoch ms */
  expiresAtMs: number;
  /** codex 可能返回新 id_token */
  idToken?: string;
}

/** 通用 token 端点响应 */
interface TokenEndpointResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  id_token?: string;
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

/** 宽松 fetch 形态（兼容 Electron net.fetch 包装——其缺 preconnect 属性，不满足完整 typeof fetch） */
type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** 发起刷新请求并解析响应（非 2xx/字段缺失抛错） */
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
    throw new Error(`token 刷新失败 (${response.status}): ${text}`);
  }
  const json = (await response.json()) as TokenEndpointResponse;
  if (!json.access_token || typeof json.expires_in !== 'number') {
    throw new Error('token 刷新响应字段缺失');
  }
  return {
    accessToken: json.access_token,
    ...(typeof json.refresh_token === 'string' && json.refresh_token
      ? { refreshToken: json.refresh_token }
      : {}),
    expiresAtMs: Date.now() + json.expires_in * 1000,
    ...(typeof json.id_token === 'string' && json.id_token ? { idToken: json.id_token } : {}),
  };
}

/**
 * codex token 刷新（client_id 与宿主 openai-codex-oauth 同源，CLI 公开值）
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

/**
 * claude token 刷新（client_id 与 claudeOauth 同源；JSON 请求体）
 */
export async function refreshClaudeToken(
  refreshToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<ProviderTokenRefreshResult> {
  return postTokenRequest(
    'https://platform.claude.com/v1/oauth/token',
    {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'refresh_token',
        client_id: '9d1c250a-e61b-44d9-88ed-5944d1962f5e',
        refresh_token: refreshToken,
      }),
    },
    fetchImpl,
  );
}

/**
 * antigravity token 刷新（client credentials 与 antigravityOauth 同源，CLI 内置 base64 对）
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
