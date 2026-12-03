// info OAuth 浏览器授权骨架：构造授权 URL、真实 HTTP 交换 token、回调解析/等待与登出编排
// info 无凭据/网络失败一律抛错，不返回伪造令牌

import type { OmpOAuthCredential } from './credentialGate';
import { timingSafeEqualString } from './secureCompare';
import type {
  OmpSignOutHook,
  OmpSignOutOptions,
  OmpSignOutResult,
} from './types';

// info fetch 注入签名
export type OmpFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

// info 授权 URL 构造入参
export interface OmpOAuthAuthorizeInput {
  // info 授权端点
  authorizeUrl: string;
  // info 客户端 id（公开客户端可省略）
  clientId?: string;
  // info 回调地址
  redirectUri: string;
  // info 防 CSRF 状态
  state: string;
  // info PKCE challenge
  codeChallenge: string;
  // info challenge 方法（缺省 S256）
  codeChallengeMethod?: 'S256' | 'plain';
  // info 申请的 scope
  scopes?: readonly string[];
  // info 额外查询参数
  extraParams?: Readonly<Record<string, string>>;
}

// info 构造 OAuth 授权 URL（保留端点已有查询参数）
export function buildOmpOAuthAuthorizeUrl(
  input: OmpOAuthAuthorizeInput,
): string {
  const url = new URL(input.authorizeUrl);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('state', input.state);
  url.searchParams.set('code_challenge', input.codeChallenge);
  url.searchParams.set(
    'code_challenge_method',
    input.codeChallengeMethod ?? 'S256',
  );
  if (input.clientId) {
    url.searchParams.set('client_id', input.clientId);
  }
  if (input.scopes && input.scopes.length > 0) {
    url.searchParams.set('scope', input.scopes.join(' '));
  }
  for (const [key, value] of Object.entries(input.extraParams ?? {})) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

// info token 交换入参
export interface OmpOAuthTokenExchangeInput {
  // info token 端点
  tokenUrl: string;
  // info 授权码
  code: string;
  // info PKCE verifier
  codeVerifier: string;
  // info 回调地址
  redirectUri?: string;
  // info 客户端 id
  clientId?: string;
  // info 额外表单字段
  extraParams?: Readonly<Record<string, string>>;
  // info 额外请求头
  headers?: Readonly<Record<string, string>>;
  // info 是否携带标准令牌字段（缺省 true）；false 时仅发 code/code_verifier 与额外字段
  includeStandardParams?: boolean;
  // info 令牌缺少 expires_in/jwt exp 时的过期兜底毫秒数
  expiresFallbackMs?: number;
  // info 取消信号
  signal?: AbortSignal;
  // info fetch 注入
  fetchImpl?: OmpFetch;
  // info 超时（缺省 15s）
  timeoutMs?: number;
}

// info token 交换结果
export interface OmpOAuthTokenResult {
  // info 访问令牌
  accessToken: string;
  // info 刷新令牌
  refreshToken?: string;
  // info 过期时间 epoch ms
  expiresAt?: number;
  // info token 类型
  tokenType?: string;
}

// info 组合调用方信号与超时信号
function resolveExchangeSignal(
  signal: AbortSignal | undefined,
  timeoutMs: number,
): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

// info 读取对象字段（非对象返回 undefined）
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

// info 从 JWT 载荷读取 exp（非 JWT 或非法载荷返回 undefined）
function decodeJwtExpiryMs(token: string): number | undefined {
  const parts = token.split('.');
  if (parts.length < 2) {
    return undefined;
  }
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1], 'base64url').toString('utf8'),
    ) as unknown;
    const claims = asRecord(payload);
    const exp = claims?.exp;
    return typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}

// info 用授权码交换 token（非 2xx 或缺少 access token 直接抛错）
export async function exchangeOmpOAuthCode(
  input: OmpOAuthTokenExchangeInput,
): Promise<OmpOAuthTokenResult> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const includeStandard = input.includeStandardParams ?? true;
  const body: Record<string, string> = {
    ...(includeStandard ? { grant_type: 'authorization_code' } : {}),
    code: input.code,
    code_verifier: input.codeVerifier,
    ...input.extraParams,
  };
  if (includeStandard && input.redirectUri) body.redirect_uri = input.redirectUri;
  if (includeStandard && input.clientId) body.client_id = input.clientId;

  const response = await fetchImpl(input.tokenUrl, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...input.headers,
    },
    body: JSON.stringify(body),
    signal: resolveExchangeSignal(input.signal, input.timeoutMs ?? 15_000),
  });

  if (!response.ok) {
    const details = await response.text().catch(() => '');
    throw new Error(
      `OAuth token exchange failed (${response.status})${details ? `: ${details.trim()}` : ''}`,
    );
  }

  const payload = asRecord(await response.json());
  const accessToken =
    typeof payload?.access_token === 'string'
      ? payload.access_token
      : typeof payload?.token === 'string'
        ? payload.token
        : '';
  if (!accessToken) {
    throw new Error('OAuth token exchange returned no access token');
  }
  const refreshToken =
    typeof payload?.refresh_token === 'string'
      ? payload.refresh_token
      : undefined;
  const expiresIn =
    typeof payload?.expires_in === 'number' ? payload.expires_in : undefined;
  const tokenType =
    typeof payload?.token_type === 'string' ? payload.token_type : undefined;
  // info 过期来源：expires_in 优先，其次 JWT exp，最后按配置兜底
  const expiresAt =
    expiresIn !== undefined
      ? Date.now() + expiresIn * 1000
      : (decodeJwtExpiryMs(accessToken) ??
        (input.expiresFallbackMs !== undefined
          ? Date.now() + input.expiresFallbackMs
          : undefined));
  return {
    accessToken,
    ...(refreshToken ? { refreshToken } : {}),
    ...(expiresAt !== undefined ? { expiresAt } : {}),
    ...(tokenType ? { tokenType } : {}),
  };
}

// info 回调默认等待超时（5 分钟）
export const DEFAULT_OMP_OAUTH_CALLBACK_TIMEOUT_MS = 300_000;

// info 回调输入解析结果（手动粘贴 / URL / 原生 scheme 均可）
export interface OmpOAuthCallbackInput {
  // info 授权码
  code?: string;
  // info 防 CSRF 状态
  state?: string;
  // info OAuth 错误码（如 access_denied）
  error?: string;
  // info 错误描述
  errorDescription?: string;
}

// info 回调判定结果：ok=换码；canceled=用户取消（不是失败）；failed=失败；ignored=伪造回调继续等待
export type OmpOAuthCallbackResult =
  | { kind: 'ok'; code: string; state: string }
  | { kind: 'canceled'; reason: string }
  | { kind: 'failed'; message: string; code?: string }
  | { kind: 'ignored'; reason: string };

// info 回调等待结果（在判定结果上追加超时）
export type OmpOAuthCallbackWaitResult =
  | OmpOAuthCallbackResult
  | { kind: 'timeout'; message: string };

// info 回调等待选项
export interface OmpOAuthCallbackWaitOptions {
  // info 超时毫秒（缺省 DEFAULT_OMP_OAUTH_CALLBACK_TIMEOUT_MS）
  timeoutMs?: number;
  // info 调用方取消信号
  signal?: AbortSignal;
}

// info 登出编排入参
export interface OmpSignOutInput {
  // info 当前凭据（缺失时视为无可移除）
  credential?: OmpOAuthCredential;
  // info 上游 sign-out hook（可选）
  hook?: OmpSignOutHook;
  // info 登出选项
  options?: OmpSignOutOptions;
  // info 本地凭据移除回调（无论 hook 是否失败都会执行）
  remove: () => void;
}

/**
 * 解析回调输入：完整 URL / 原生 scheme / 查询串 / 裸授权码。
 * @param input 回调输入文本
 * @returns 解析出的 code/state/error（无有效字段返回空对象）
 */
export function parseOmpCallbackInput(input: string): OmpOAuthCallbackInput {
  const text = input.trim();
  if (!text) {
    return {};
  }
  const hasAssignment = text.includes('=');
  // info 无等号时仅裸授权码有意义；完整回调 URL 无查询参数视为无有效输入
  if (!hasAssignment) {
    if (text.includes('://')) {
      return {};
    }
    return { code: text };
  }
  const queryIndex = text.indexOf('?');
  const query = queryIndex >= 0 ? text.slice(queryIndex + 1) : text;
  const params = new URLSearchParams(query);
  const code = params.get('code') ?? undefined;
  const state = params.get('state') ?? undefined;
  const error = params.get('error') ?? undefined;
  const errorDescription = params.get('error_description') ?? undefined;
  return {
    ...(code !== undefined ? { code } : {}),
    ...(state !== undefined ? { state } : {}),
    ...(error !== undefined ? { error } : {}),
    ...(errorDescription !== undefined ? { errorDescription } : {}),
  };
}

/**
 * 判定回调结果：state 恒定时间比较；access_denied 且 state 匹配视为取消；
 * state 不匹配的错误回调忽略（防止本地进程伪造取消），授权码 state 不匹配直接失败。
 * @param input 回调输入文本
 * @param expectedState 期望 state（缺省不校验）
 * @returns 回调判定结果
 */
export function resolveOmpOAuthCallback(
  input: string,
  expectedState?: string,
): OmpOAuthCallbackResult {
  const parsed = parseOmpCallbackInput(input);
  const expected =
    typeof expectedState === 'string' && expectedState.length > 0
      ? expectedState
      : undefined;
  const genuine =
    expected === undefined ||
    (parsed.state !== undefined && timingSafeEqualString(parsed.state, expected));
  if (parsed.error) {
    // info 用户取消：仅当 state 匹配时才算取消，否则视为伪造回调继续等待
    if (parsed.error === 'access_denied' && genuine) {
      return { kind: 'canceled', reason: 'Sign-in canceled (access_denied)' };
    }
    if (!genuine) {
      return { kind: 'ignored', reason: 'state_mismatch' };
    }
    return {
      kind: 'failed',
      message: `Authorization failed: ${parsed.errorDescription ?? parsed.error}`,
      code: parsed.error,
    };
  }
  if (parsed.code) {
    if (!genuine) {
      return { kind: 'failed', message: 'OAuth state mismatch', code: 'state_mismatch' };
    }
    return { kind: 'ok', code: parsed.code, state: parsed.state ?? '' };
  }
  return { kind: 'failed', message: 'OAuth callback missing code', code: 'missing_code' };
}

/**
 * 等待浏览器回调并判定结果：超时返回 timeout（失败语义，不是取消），
 * 调用方取消返回 failed{code:'aborted'}。
 * @param callback 回调输入来源（Promise 或返回 Promise 的函数）
 * @param expectedState 期望 state
 * @param options 超时与取消选项
 * @returns 回调等待结果
 */
export async function awaitOmpOAuthCallback(
  callback: Promise<string> | (() => Promise<string>),
  expectedState: string,
  options: OmpOAuthCallbackWaitOptions = {},
): Promise<OmpOAuthCallbackWaitResult> {
  const timeoutMs =
    typeof options.timeoutMs === 'number' &&
    Number.isFinite(options.timeoutMs) &&
    options.timeoutMs > 0
      ? Math.floor(options.timeoutMs)
      : DEFAULT_OMP_OAUTH_CALLBACK_TIMEOUT_MS;
  const callbackPromise = Promise.resolve(
    typeof callback === 'function' ? callback() : callback,
  )
    .then((input) => resolveOmpOAuthCallback(input, expectedState))
    .catch((error: unknown): OmpOAuthCallbackResult => ({
      kind: 'failed',
      message: error instanceof Error ? error.message : String(error),
      code: 'callback_error',
    }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const races: Array<Promise<OmpOAuthCallbackWaitResult>> = [
    callbackPromise,
    new Promise<OmpOAuthCallbackWaitResult>((resolve) => {
      timer = setTimeout(
        () =>
          resolve({
            kind: 'timeout',
            message: `OAuth callback timed out after ${timeoutMs}ms`,
          }),
        timeoutMs,
      );
    }),
  ];
  const signal = options.signal;
  if (signal) {
    if (signal.aborted) {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      return { kind: 'failed', message: 'OAuth callback aborted', code: 'aborted' };
    }
    races.push(
      new Promise<OmpOAuthCallbackWaitResult>((resolve) => {
        onAbort = () =>
          resolve({ kind: 'failed', message: 'OAuth callback aborted', code: 'aborted' });
        signal.addEventListener('abort', onAbort, { once: true });
      }),
    );
  }
  try {
    return await Promise.race(races);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    if (signal && onAbort) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

/**
 * 执行登出：上游 sign-out hook 失败仍无条件移除本地凭据，并回传 signOutError。
 * @param input 登出编排入参
 * @returns 移除结果（无凭据时 removed=false 且不调用 hook）
 */
export async function runOmpSignOut(input: OmpSignOutInput): Promise<OmpSignOutResult> {
  if (!input.credential) {
    return { removed: false };
  }
  let signOutError: string | undefined;
  if (input.hook) {
    try {
      await input.hook(input.credential, input.options ?? {});
    } catch (error) {
      signOutError = error instanceof Error ? error.message : String(error);
    }
  }
  input.remove();
  return signOutError !== undefined
    ? { removed: true, signOutError }
    : { removed: true };
}
