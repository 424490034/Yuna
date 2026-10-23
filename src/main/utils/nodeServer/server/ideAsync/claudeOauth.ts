/**
 * claudeOauth — Anthropic OAuth 登录纯逻辑（PKCE + loopback 回调）
 *
 * 端点：
 * - 授权：https://claude.com/cai/oauth/authorize（copy/paste 友好 code=true 模式）
 * - token：https://platform.claude.com/v1/oauth/token
 * - profile：https://api.anthropic.com/api/oauth/profile
 * 客户端 ID 为 Claude Code CLI 公开 client_id；回调走本地 loopback server。
 */
import { createHash, randomBytes } from 'node:crypto';
import http, { createServer } from 'node:http';

/** Claude Code CLI 公开 client_id */
const CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e';
/** 授权端点（claude.ai 订阅体系） */
const AUTHORIZE_URL = 'https://claude.com/cai/oauth/authorize';
/** token 端点 */
const TOKEN_URL = 'https://platform.claude.com/v1/oauth/token';
/** 用户资料端点（email 展示用） */
const PROFILE_URL = 'https://api.anthropic.com/api/oauth/profile';
/** 本地回调地址（loopback） */
export const CLAUDE_OAUTH_PORT = 51120;
/** 本地回调路径 */
export const CLAUDE_OAUTH_PATH = '/auth/claude/callback';
/** 授权 scopes（推理 + 资料 + 会话） */
const SCOPES = 'user:profile user:inference user:sessions:claude_code';

/** 登录凭据 */
export interface ClaudeOAuthCredentials {
  accessToken: string;
  refreshToken: string;
  /** epoch ms */
  expiresAtMs: number;
  scopes?: string[];
  email?: string;
}

/** PKCE + state */
interface ClaudeAuthorizeFlow {
  verifier: string;
  state: string;
  url: string;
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
async function listenServer(
  server: import('node:http').Server,
  port: number,
): Promise<void> {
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

/** token 端点响应 */
interface ClaudeTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}

/** profile 响应宽松形状 */
interface ClaudeProfileResponse {
  email?: string;
}

/** base64url 编码 */
function toBase64Url(buffer: Buffer): string {
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/** 生成 PKCE 对 */
function createPkce(): { verifier: string; challenge: string } {
  const verifier = toBase64Url(randomBytes(32));
  const challenge = toBase64Url(createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

/** 构造授权 flow（verifier/state/授权 URL） */
export function buildClaudeAuthorizeFlow(): ClaudeAuthorizeFlow {
  const { verifier, challenge } = createPkce();
  const state = toBase64Url(randomBytes(32));
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set('code', 'true');
  url.searchParams.set('client_id', CLIENT_ID);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set(
    'redirect_uri',
    `http://localhost:${CLAUDE_OAUTH_PORT}${CLAUDE_OAUTH_PATH}`,
  );
  url.searchParams.set('scope', SCOPES);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  return { verifier, state, url: url.toString() };
}

/** 本地回调 server */
export interface ClaudeLocalServer {
  close: () => void;
  waitForCode: (
    timeoutMs: number,
    shouldAbort?: () => boolean,
  ) => Promise<{ code: string } | null>;
}

/** 启动本地回调 server（端口占用返回 null） */
export function startClaudeLocalServer(
  state: string,
): Promise<ClaudeLocalServer | null> {
  let lastCode: string | null = null;

  const server = createServer((req, res) => {
    try {
      const url = new URL(req.url || '', 'http://localhost');
      // info /cancel 端点供新登录实例通知旧实例自关闭释放端口
      if (url.pathname === '/cancel') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(
          '<!doctype html><html><body><p>已取消，请关闭此页面。</p></body></html>',
        );
        server.close();
        return;
      }
      if (url.pathname !== CLAUDE_OAUTH_PATH) {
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
      res.end(
        '<!doctype html><html><body><p>授权成功，请返回应用继续。</p></body></html>',
      );
    } catch {
      res.statusCode = 500;
      res.end('Internal error');
    }
  });

  // info bind 127.0.0.1 + EADDRINUSE 时通知残留实例自取消再重试；
  // info 重试耗尽才返回 null，错误不再被静默吞掉
  return (async () => {
    try {
      await listenServer(server, CLAUDE_OAUTH_PORT);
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
export async function exchangeClaudeCode(
  input: {
    code: string;
    verifier: string;
    state: string;
  },
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresAtMs: number;
  scopes?: string[];
}> {
  const response = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      client_id: CLIENT_ID,
      code: input.code,
      state: input.state || input.verifier,
      redirect_uri: `http://localhost:${CLAUDE_OAUTH_PORT}${CLAUDE_OAUTH_PATH}`,
      code_verifier: input.verifier,
    }),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Claude token 交换失败 (${response.status}): ${text}`);
  }
  const json = (await response.json()) as ClaudeTokenResponse;
  if (!json.access_token || !json.refresh_token) {
    throw new Error('Claude token 响应字段缺失');
  }
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAtMs: Date.now() + (json.expires_in ?? 3600) * 1000,
    ...(typeof json.scope === 'string'
      ? { scopes: json.scope.split(' ') }
      : {}),
  };
}

/** 拉取用户 email（失败不阻断主流程） */
export async function fetchClaudeEmail(
  accessToken: string,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<string | undefined> {
  try {
    const response = await fetchImpl(PROFILE_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) {
      return undefined;
    }
    const json = (await response.json()) as ClaudeProfileResponse;
    return typeof json.email === 'string' ? json.email : undefined;
  } catch {
    return undefined;
  }
}
