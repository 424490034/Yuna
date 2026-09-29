/**
 * feishuOauthCore — 飞书 user_access_token OAuth 纯逻辑（无 Electron 依赖，可单测）
 *
 * 流程：构造授权 URL（app_id/redirect_uri/state）→ 本地 http server 收 code →
 * token 端点换 user_access_token + refresh_token → user_info 取 open_id/name。
 * 端点：https://open.feishu.cn/open-apis（授权与 token 均走官方 v1/v2 协议）。
 */
import { createServer, type Server } from 'node:http';

/** 飞书授权端点 */
const AUTHORIZE_URL = 'https://accounts.feishu.cn/open-apis/authen/v1/authorize';
/** 飞书 v2 token 端点（user_access_token / refresh_token 交换） */
const TOKEN_URL = 'https://open.feishu.cn/open-apis/authen/v2/oauth/token';
/** 用户信息端点（open_id/name） */
const USER_INFO_URL = 'https://open.feishu.cn/open-apis/authen/v1/user_info';
/** 本地回调默认端口 */
export const FEISHU_OAUTH_PORT = 1456;
/** 本地回调绑定地址（显式 IPv4 loopback：避免 listen('localhost') 只绑到 ::1，
 *  在禁用/不可达 IPv6 的环境下导致回调不可达；127.0.0.1 对 127.0.0.1 与 localhost 客户端均可服务） */
export const FEISHU_OAUTH_HOST = '127.0.0.1';
/** 本地回调路径 */
export const FEISHU_OAUTH_PATH = '/auth/feishu/callback';

/** OAuth 成功凭据 */
export interface FeishuOAuthCredentials {
  userAccessToken: string;
  userRefreshToken: string;
  /** epoch ms */
  expiresAtMs: number;
  openId?: string;
  name?: string;
}

/** 构造授权 URL 所需入参 */
export interface FeishuAuthorizeInput {
  appId: string;
  appSecret: string;
  redirectUri: string;
  state?: string;
}

/** token 端点响应（v2） */
interface FeishuTokenResponse {
  code?: number;
  msg?: string;
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
}

/** user_info 响应（v1 data 包裹） */
interface FeishuUserInfoResponse {
  code?: number;
  msg?: string;
  data?: {
    open_id?: string;
    name?: string;
  };
}

/** 生成本次授权 state（防 CSRF） */
export function createFeishuState(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/** 构造飞书授权页 URL（user_access_token 授权码流程） */
export function buildFeishuAuthorizeUrl(input: FeishuAuthorizeInput): string {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set('app_id', input.appId);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('state', input.state ?? '');
  return url.toString();
}

/** 本地回调 server（waitForCode 轮询；close 释放端口） */
export interface FeishuLocalServer {
  close: () => void;
  waitForCode: (timeoutMs: number) => Promise<{ code: string } | null>;
}

/** 启动本地回调 server（端口占用返回 null） */
export function startFeishuLocalServer(state: string): Promise<FeishuLocalServer | null> {
  let lastCode: string | null = null;

  const server: Server = createServer((req, res) => {
    try {
      const url = new URL(req.url || '', 'http://localhost');
      if (url.pathname !== FEISHU_OAUTH_PATH) {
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
      .listen(FEISHU_OAUTH_PORT, FEISHU_OAUTH_HOST, () => {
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

/** 授权码换 token（v2 端点；grant_type=authorization_code） */
export async function exchangeFeishuCode(input: {
  appId: string;
  appSecret: string;
  code: string;
  redirectUri: string;
}): Promise<{ userAccessToken: string; userRefreshToken: string; expiresAtMs: number }> {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      client_id: input.appId,
      client_secret: input.appSecret,
      code: input.code,
      redirect_uri: input.redirectUri,
    }),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`飞书 token 交换失败 (${response.status}): ${text}`);
  }
  const json = (await response.json()) as FeishuTokenResponse;
  if (!json.access_token || !json.refresh_token || typeof json.expires_in !== 'number') {
    throw new Error(`飞书 token 响应字段缺失: ${json.msg ?? 'unknown'}`);
  }
  return {
    userAccessToken: json.access_token,
    userRefreshToken: json.refresh_token,
    expiresAtMs: Date.now() + json.expires_in * 1000,
  };
}

/** 拉取授权用户信息（open_id/name，失败不阻断主流程） */
export async function fetchFeishuUserInfo(
  userAccessToken: string,
): Promise<{ openId?: string; name?: string }> {
  try {
    const response = await fetch(USER_INFO_URL, {
      method: 'GET',
      headers: { Authorization: `Bearer ${userAccessToken}` },
    });
    if (!response.ok) {
      return {};
    }
    const json = (await response.json()) as FeishuUserInfoResponse;
    if (json.code !== 0) {
      return {};
    }
    return { openId: json.data?.open_id, name: json.data?.name };
  } catch {
    return {};
  }
}

/** user_access_token 静默续签边距（到期前 60 秒；与渲染层类型注释语义一致） */
export const FEISHU_USER_TOKEN_REFRESH_MARGIN_MS = 60_000;

/** 静默续签 user_access_token（v2 端点；grant_type=refresh_token，refresh_token 轮换） */
export async function refreshFeishuUserToken(input: {
  appId: string;
  appSecret: string;
  refreshToken: string;
  fetchImpl?: typeof fetch;
}): Promise<{ userAccessToken: string; userRefreshToken: string; expiresAtMs: number }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      client_id: input.appId,
      client_secret: input.appSecret,
      refresh_token: input.refreshToken,
    }),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`飞书 token 续签失败 (${response.status}): ${text}`);
  }
  const json = (await response.json()) as FeishuTokenResponse;
  if (!json.access_token || !json.refresh_token || typeof json.expires_in !== 'number') {
    throw new Error(`飞书 token 续签响应字段缺失: ${json.msg ?? 'unknown'}`);
  }
  return {
    userAccessToken: json.access_token,
    userRefreshToken: json.refresh_token,
    expiresAtMs: Date.now() + json.expires_in * 1000,
  };
}
