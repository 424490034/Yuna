/**
 * antigravityOauth — Google Antigravity OAuth 登录纯逻辑（PKCE + loopback 回调）
 *
 * 端点（Google Cloud Code Assist 体系）：
 * - 授权：https://accounts.google.com/o/oauth2/v2/auth（offline + consent）
 * - token：https://oauth2.googleapis.com/token
 * - loadCodeAssist：https://cloudcode-pa.googleapis.com/v1internal/loadCodeAssist（projectId 获取）
 * client credentials 为 Antigravity CLI 公开 client_id/secret（base64 对）。
 */
import { createHash, randomBytes } from 'node:crypto';
import http, { createServer } from 'node:http';

/** Antigravity CLI 公开 client credentials（base64 对，CLI 内置） */
const CLIENT_ID_B64 = 'Njc4NzA2NzMzOTQyLXI0MnVxOGlwNzA4c2UyYWJqZ3V0bzN0c3R0dTJ1c3M0YXQuYXBwcy5nb29nbGV1c2VyY29udGVudC5jb20=';
const CLIENT_SECRET_B64 = 'R09DU1BYLWlFd1oySHM2UmxzU01wOG1kb09kczhCbEhxYw==';

/** 授权端点 */
const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
/** token 端点 */
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
/** Cloud Code Assist loadCodeAssist 端点（projectId 查询） */
const LOAD_CODE_ASSIST_URL = 'https://cloudcode-pa.googleapis.com/v1internal/loadCodeAssist';
/** 本地回调端口/路径 */
export const ANTIGRAVITY_OAUTH_PORT = 51121;
/** 本地回调路径 */
export const ANTIGRAVITY_OAUTH_PATH = '/auth/antigravity/callback';
/** 授权 scopes */
const SCOPES = [
  'https://www.googleapis.com/auth/cloud-platform',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

/** 登录凭据 */
export interface AntigravityOAuthCredentials {
  accessToken: string;
  refreshToken: string;
  /** epoch ms */
  expiresAtMs: number;
  email?: string;
  projectId?: string;
}

/** PKCE + state */
interface AntigravityAuthorizeFlow {
  verifier: string;
  state: string;
  url: string;
}

/** token 响应 */
interface GoogleTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
}

/** 用户信息响应 */
interface GoogleUserInfoResponse {
  email?: string;
}

/** loadCodeAssist 响应宽松形状 */
interface LoadCodeAssistResponse {
  currentTier?: unknown;
  cloudaicompanionProject?: string;
}

/** base64url */
function toBase64Url(buffer: Buffer): string {
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/** PKCE 对 */
function createPkce(): { verifier: string; challenge: string } {
  const verifier = toBase64Url(randomBytes(32));
  const challenge = toBase64Url(createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

/** 解码 CLI 内置 client credentials */
function clientId(): string {
  return Buffer.from(CLIENT_ID_B64, 'base64').toString('utf8');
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
async function listenServer(server: import('node:http').Server, port: number): Promise<void> {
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
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'EADDRINUSE' || cancelAttempted) {
        throw err;
      }
      cancelAttempted = true;
      await sendCancelRequest(port);
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error(`Port 127.0.0.1:${port} is already in use.`);
}

function clientSecret(): string {
  return Buffer.from(CLIENT_SECRET_B64, 'base64').toString('utf8');
}

/** 构造授权 flow */
export function buildAntigravityAuthorizeFlow(): AntigravityAuthorizeFlow {
  const { verifier, challenge } = createPkce();
  const state = toBase64Url(randomBytes(32));
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set('client_id', clientId());
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', `http://localhost:${ANTIGRAVITY_OAUTH_PORT}${ANTIGRAVITY_OAUTH_PATH}`);
  url.searchParams.set('scope', SCOPES.join(' '));
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  return { verifier, state, url: url.toString() };
}

/** 本地回调 server */
export interface AntigravityLocalServer {
  close: () => void;
  waitForCode: (timeoutMs: number, shouldAbort?: () => boolean) => Promise<{ code: string } | null>;
}

/** 启动本地回调 server（端口占用返回 null） */
export function startAntigravityLocalServer(state: string): Promise<AntigravityLocalServer | null> {
  let lastCode: string | null = null;

  const server = createServer((req, res) => {
    try {
      const url = new URL(req.url || '', 'http://localhost');
      // info /cancel 端点供新登录实例通知旧实例自关闭释放端口
      if (url.pathname === '/cancel') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end('<!doctype html><html><body><p>已取消，请关闭此页面。</p></body></html>');
        server.close();
        return;
      }
      if (url.pathname !== ANTIGRAVITY_OAUTH_PATH) {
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
      res.end('<!doctype html><html><body><p>授权成功，请返回应用继续。</p></body></html>');
    } catch {
      res.statusCode = 500;
      res.end('Internal error');
    }
  });

  // info bind 127.0.0.1 + EADDRINUSE 时通知残留实例自取消再重试；
  // info 重试耗尽才返回 null，错误不再被静默吞掉
  return (async () => {
    try {
      await listenServer(server, ANTIGRAVITY_OAUTH_PORT);
    } catch {
      return null;
    }
    return {
      close: () => server.close(),
      waitForCode: async (timeoutMs: number, shouldAbort?: () => boolean) => {
        const step = 100;
        for (let waited = 0; waited < timeoutMs; waited += step) {
          // info 硬取消检查（cancel 闭包立即 settle 语义）：取消时不再等待回调
          if (shouldAbort?.()) {
            return null;
          }
          if (lastCode) {
            return { code: lastCode };
          }
          await new Promise((r) => setTimeout(r, step));
        }
        return null;
      },
    };
  })();
}

/** 授权码换 token */
export async function exchangeAntigravityCode(
  input: {
    code: string;
    verifier: string;
  },
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<{ accessToken: string; refreshToken: string; expiresAtMs: number }> {
  const response = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId(),
      client_secret: clientSecret(),
      code: input.code,
      code_verifier: input.verifier,
      redirect_uri: `http://localhost:${ANTIGRAVITY_OAUTH_PORT}${ANTIGRAVITY_OAUTH_PATH}`,
    }),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Antigravity token 交换失败 (${response.status}): ${text}`);
  }
  const json = (await response.json()) as GoogleTokenResponse;
  if (!json.access_token || !json.refresh_token) {
    throw new Error('Antigravity token 响应字段缺失');
  }
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAtMs: Date.now() + (json.expires_in ?? 3600) * 1000,
  };
}

/** 拉取用户 email */
export async function fetchAntigravityEmail(
  accessToken: string,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<string | undefined> {
  try {
    const response = await fetchImpl('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) {
      return undefined;
    }
    const json = (await response.json()) as GoogleUserInfoResponse;
    return typeof json.email === 'string' ? json.email : undefined;
  } catch {
    return undefined;
  }
}

/** 查询 Cloud Code Assist projectId（失败返回 undefined，不阻断登录） */
export async function fetchAntigravityProjectId(
  accessToken: string,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<string | undefined> {
  try {
    const response = await fetchImpl(LOAD_CODE_ASSIST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'x-goog-user-project': '',
      },
      body: JSON.stringify({ metadata: { ideType: 'ANTIGRAVITY', platform: 'DESKTOP' } }),
    });
    if (!response.ok) {
      return undefined;
    }
    const json = (await response.json()) as LoadCodeAssistResponse;
    return typeof json.cloudaicompanionProject === 'string' ? json.cloudaicompanionProject : undefined;
  } catch {
    return undefined;
  }
}
