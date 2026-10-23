import { createHash, randomBytes } from 'node:crypto';
import http, { createServer } from 'node:http';
import { proxyAwareFetch } from './proxy-fetch';

const CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const AUTHORIZE_URL = 'https://auth.openai.com/oauth/authorize';
const TOKEN_URL = 'https://auth.openai.com/oauth/token';
// Must match the redirect URI expected by OpenAI Codex OAuth client.
const REDIRECT_URI = 'http://localhost:1455/auth/callback';
const SCOPE = 'openid profile email offline_access';
const JWT_CLAIM_PATH = 'https://api.openai.com/auth';
const ORIGINATOR = 'codex_cli_rs';

const SUCCESS_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authentication successful</title>
</head>
<body>
  <p>Authentication successful. Return to YuanX to continue.</p>
</body>
</html>`;

export interface OpenAICodexOAuthCredentials {
  access: string;
  refresh: string;
  expires: number;
  accountId: string;
  email?: string;
  /** id_token（plan/账户 claims 兜底推导数据源，登录态完整留存） */
  idToken?: string;
}

interface OpenAICodexAuthorizationFlow {
  verifier: string;
  state: string;
  url: string;
}

interface OpenAICodexLocalServer {
  close: () => void;
  waitForCode: (options?: { timeoutMs?: number; shouldAbort?: () => boolean }) => Promise<{ code: string } | null>;
}

function toBase64Url(buffer: Buffer): string {
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function createPkce(): { verifier: string; challenge: string } {
  const verifier = toBase64Url(randomBytes(32));
  const challenge = toBase64Url(createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function createState(): string {
  return toBase64Url(randomBytes(32));
}

function parseAuthorizationInput(input: string): { code?: string; state?: string } {
  const value = input.trim();
  if (!value) {
    return {};
  }

  try {
    const url = new URL(value);
    return {
      code: url.searchParams.get('code') ?? undefined,
      state: url.searchParams.get('state') ?? undefined,
    };
  } catch {
    // not a URL
  }

  if (value.includes('#')) {
    const [code, state] = value.split('#', 2);
    return { code, state };
  }

  if (value.includes('code=')) {
    const params = new URLSearchParams(value);
    return {
      code: params.get('code') ?? undefined,
      state: params.get('state') ?? undefined,
    };
  }

  return { code: value };
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return null;
    }

    const payload = parts[1];
    if (!payload) {
      return null;
    }

    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const decoded = Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(decoded) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function getAccountIdFromAccessToken(accessToken: string): string | null {
  const payload = decodeJwtPayload(accessToken);
  const authClaims = payload?.[JWT_CLAIM_PATH];
  if (!authClaims || typeof authClaims !== 'object') {
    return null;
  }

  const accountId = (authClaims as Record<string, unknown>).chatgpt_account_id;
  if (typeof accountId !== 'string' || !accountId.trim()) {
    return null;
  }

  return accountId;
}

/** 从 id_token claims 提取账户 email */
function getEmailFromIdToken(idToken: string): string | null {
  const payload = decodeJwtPayload(idToken);
  const email = payload?.email;
  return typeof email === 'string' && email.trim() ? email : null;
}

/**
 * 通知旧实例自取消：端口被残留实例占用时，
 * 请求其 /cancel 端点使其主动退出并释放端口，随后本实例即可成功绑定
 */
function sendCancelRequest(port: number): Promise<void> {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/cancel',
        method: 'GET',
        timeout: 2_000,
        headers: { Connection: 'close' },
      },
      (res) => {
        res.resume();
        res.on('end', resolve);
      },
    );
    req.on('timeout', () => {
      req.destroy();
      resolve();
    });
    req.on('error', () => resolve());
    req.end();
  });
}

/**
 * 带重试与自取消的端口绑定：bind 127.0.0.1；
 * EADDRINUSE 时先请求残留实例 /cancel 自关闭，再重试绑定（最多 10 次）
 */
async function listenServer(server: import('node:http').Server, port: number): Promise<boolean> {
  let cancelAttempted = false;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (err: NodeJS.ErrnoException) => {
          server.off('error', onError);
          reject(err);
        };
        const onListening = () => {
          server.off('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        // info bind 127.0.0.1：回调 redirect_uri 主机名为 localhost，
        // Chrome 等浏览器对 localhost 默认按 IPv4 回环解析，单栈 IPv4 绑定即可稳定接收
        server.listen(port, '127.0.0.1');
      });
      return true;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'EADDRINUSE' || cancelAttempted) {
        return false;
      }
      cancelAttempted = true;
      await sendCancelRequest(port);
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  return false;
}

async function createAuthorizationFlow(): Promise<OpenAICodexAuthorizationFlow> {
  const { verifier, challenge } = createPkce();
  const state = createState();
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', CLIENT_ID);
  url.searchParams.set('redirect_uri', REDIRECT_URI);
  url.searchParams.set('scope', SCOPE);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  url.searchParams.set('id_token_add_organizations', 'true');
  url.searchParams.set('codex_cli_simplified_flow', 'true');
  url.searchParams.set('originator', ORIGINATOR);

  return { verifier, state, url: url.toString() };
}

function startLocalOAuthServer(state: string): Promise<OpenAICodexLocalServer | null> {
  let lastCode: string | null = null;

  const server = createServer((req, res) => {
    try {
      const url = new URL(req.url || '', 'http://localhost');
      // info /cancel 端点供新登录实例通知旧实例自关闭释放端口
      if (url.pathname === '/cancel') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end('<!doctype html><html><body><p>Cancelled. You can close this window.</p></body></html>');
        server.close();
        return;
      }
      if (url.pathname !== '/auth/callback') {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }

      if (url.searchParams.get('state') !== state) {
        res.statusCode = 400;
        res.end('State mismatch');
        return;
      }

      const code = url.searchParams.get('code');
      if (!code) {
        res.statusCode = 400;
        res.end('Missing authorization code');
        return;
      }

      lastCode = code;
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(SUCCESS_HTML);
    } catch {
      res.statusCode = 500;
      res.end('Internal error');
    }
  });

  // info listen 重试后再判失败，错误不再被静默吞掉（重试耗尽才返回 null）
  // info bind 127.0.0.1 + EADDRINUSE 时通知残留实例自取消再重试；
  // info 重试耗尽才返回 null，错误不再被静默吞掉
  return (async () => {
    const bound = await listenServer(server, 1455);
    if (!bound) {
      return null;
    }
    return {
      close: () => server.close(),
      waitForCode: async (options?: { timeoutMs?: number; shouldAbort?: () => boolean }) => {
        // info 缺省 60s 保持宿主既有行为；IDE 登录透传 UI 超时（5 分钟）
        const timeoutMs = options?.timeoutMs ?? 60_000;
        const deadline = Date.now() + timeoutMs;
        const sleep = () => new Promise((r) => setTimeout(r, 100));
        while (Date.now() < deadline) {
          // info 硬取消检查：取消时立即停止等待回调
          if (options?.shouldAbort?.()) {
            return null;
          }
          if (lastCode) {
            return { code: lastCode };
          }
          await sleep();
        }
        return null;
      },
    };
  })();
}

/** OAuth token 交换 fetch 形状（调用方可注入提供商代理 fetch；缺省走系统代理感知 fetch） */
type OAuthFetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

async function exchangeAuthorizationCode(
  code: string,
  verifier: string,
  fetchImpl: OAuthFetchLike = (input, init) =>
    proxyAwareFetch(
      typeof input === 'string' || input instanceof URL ? input : input.url,
      init,
    ),
): Promise<{ access: string; refresh: string; expires: number; idToken?: string }> {
  const response = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: CLIENT_ID,
      code,
      code_verifier: verifier,
      redirect_uri: REDIRECT_URI,
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`OpenAI token exchange failed (${response.status}): ${text}`);
  }

  const json = await response.json() as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    id_token?: string;
  };
  if (!json.access_token || !json.refresh_token || typeof json.expires_in !== 'number') {
    throw new Error('OpenAI token response missing fields');
  }

  return {
    access: json.access_token,
    refresh: json.refresh_token,
    expires: Date.now() + json.expires_in * 1000,
    ...(typeof json.id_token === 'string' && json.id_token ? { idToken: json.id_token } : {}),
  };
}

export async function loginOpenAICodexOAuth(options: {
  openUrl: (url: string) => Promise<void>;
  onProgress?: (message: string) => void;
  onManualCodeRequired?: (payload: { authorizationUrl: string; reason: 'port_in_use' | 'callback_timeout' }) => void;
  onManualCodeInput?: () => Promise<string>;
  /** 回调等待超时毫秒（缺省 60s 保持宿主既有行为；IDE 登录透传 UI 超时） */
  callbackTimeoutMs?: number;
  /** 硬取消探针（返回 true 时立即停止等待） */
  shouldAbort?: () => boolean;
  /** token 交换 fetch 注入（IDE 登录传提供商代理 fetch；缺省系统代理感知 fetch） */
  tokenFetch?: OAuthFetchLike;
}): Promise<OpenAICodexOAuthCredentials> {
  const { verifier, state, url } = await createAuthorizationFlow();
  options.onProgress?.('Opening OpenAI sign-in page…');

  const server = await startLocalOAuthServer(state);

  try {
    await options.openUrl(url);
    options.onProgress?.(
      server ? 'Waiting for OpenAI OAuth callback…' : 'Callback port unavailable, waiting for manual authorization code…',
    );

    let code: string | undefined;
    if (server) {
      const result = await server.waitForCode({
        timeoutMs: options.callbackTimeoutMs,
        shouldAbort: options.shouldAbort,
      });
      code = result?.code ?? undefined;
      if (!code && options.onManualCodeInput) {
        options.onManualCodeRequired?.({ authorizationUrl: url, reason: 'callback_timeout' });
        code = await options.onManualCodeInput();
      }
    } else {
      if (!options.onManualCodeInput) {
        throw new Error('Cannot start OpenAI OAuth callback server on localhost:1455');
      }
      options.onManualCodeRequired?.({ authorizationUrl: url, reason: 'port_in_use' });
      code = await options.onManualCodeInput();
    }

    if (!code) {
      throw new Error('Missing OpenAI authorization code');
    }

    const parsed = parseAuthorizationInput(code);
    if (parsed.state && parsed.state !== state) {
      throw new Error('OpenAI OAuth state mismatch');
    }
    code = parsed.code;

    if (!code) {
      throw new Error('Missing OpenAI authorization code');
    }

    const token = await exchangeAuthorizationCode(code, verifier, options.tokenFetch);
    const accountId = getAccountIdFromAccessToken(token.access);
    if (!accountId) {
      throw new Error('Failed to extract OpenAI accountId from token');
    }

    return {
      access: token.access,
      refresh: token.refresh,
      expires: token.expires,
      accountId,
      // info 凭证完整留存：idToken 参与 plan/email 推导
      ...(token.idToken ? { idToken: token.idToken } : {}),
      ...(token.idToken ? { email: getEmailFromIdToken(token.idToken) ?? undefined } : {}),
    };
  } finally {
    server?.close();
  }
}
