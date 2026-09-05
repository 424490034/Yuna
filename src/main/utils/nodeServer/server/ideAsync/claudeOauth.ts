/**
 * claudeOauth — Anthropic OAuth 登录纯逻辑（PKCE + loopback 回调）
 *
 * 端点（对齐 Claude Code CLI 形态）：
 * - 授权：https://claude.com/cai/oauth/authorize（copy/paste 友好 code=true 模式）
 * - token：https://platform.claude.com/v1/oauth/token
 * - profile：https://api.anthropic.com/api/oauth/profile
 * 客户端 ID 为 Claude Code CLI 公开 client_id；回调走本地 loopback server。
 */
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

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
  url.searchParams.set('redirect_uri', `http://localhost:${CLAUDE_OAUTH_PORT}${CLAUDE_OAUTH_PATH}`);
  url.searchParams.set('scope', SCOPES);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  return { verifier, state, url: url.toString() };
}

/** 本地回调 server */
export interface ClaudeLocalServer {
  close: () => void;
  waitForCode: (timeoutMs: number) => Promise<{ code: string } | null>;
}

/** 启动本地回调 server（端口占用返回 null） */
export function startClaudeLocalServer(state: string): Promise<ClaudeLocalServer | null> {
  let lastCode: string | null = null;

  const server = createServer((req, res) => {
    try {
      const url = new URL(req.url || '', 'http://localhost');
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
      res.end('<!doctype html><html><body><p>授权成功，请返回应用继续。</p></body></html>');
    } catch {
      res.statusCode = 500;
      res.end('Internal error');
    }
  });

  return new Promise((resolve) => {
    server
      .listen(CLAUDE_OAUTH_PORT, 'localhost', () => {
        resolve({
          close: () => server.close(),
          waitForCode: async (timeoutMs: number) => {
            const step = 100;
            for (let waited = 0; waited < timeoutMs; waited += step) {
              if (lastCode) {
                return { code: lastCode };
              }
              await new Promise((r) => setTimeout(r, step));
            }
            return null;
          },
        });
      })
      .on('error', () => {
        resolve(null);
      });
  });
}

/** 授权码换 token */
export async function exchangeClaudeCode(input: {
  code: string;
  verifier: string;
  state: string;
}): Promise<{ accessToken: string; refreshToken: string; expiresAtMs: number; scopes?: string[] }> {
  const response = await fetch(TOKEN_URL, {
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
    ...(typeof json.scope === 'string' ? { scopes: json.scope.split(' ') } : {}),
  };
}

/** 拉取用户 email（失败不阻断主流程） */
export async function fetchClaudeEmail(accessToken: string): Promise<string | undefined> {
  try {
    const response = await fetch(PROFILE_URL, {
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
