// info OAuth 浏览器授权骨架：构造授权 URL 并用真实 HTTP 交换 token
// info 无凭据/网络失败一律抛错，不返回伪造令牌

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

// info 用授权码交换 token（非 2xx 或缺少 access token 直接抛错）
export async function exchangeOmpOAuthCode(
  input: OmpOAuthTokenExchangeInput,
): Promise<OmpOAuthTokenResult> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const body: Record<string, string> = {
    grant_type: 'authorization_code',
    code: input.code,
    code_verifier: input.codeVerifier,
    ...input.extraParams,
  };
  if (input.redirectUri) body.redirect_uri = input.redirectUri;
  if (input.clientId) body.client_id = input.clientId;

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
  return {
    accessToken,
    ...(refreshToken ? { refreshToken } : {}),
    ...(expiresIn !== undefined
      ? { expiresAt: Date.now() + expiresIn * 1000 }
      : {}),
    ...(tokenType ? { tokenType } : {}),
  };
}
