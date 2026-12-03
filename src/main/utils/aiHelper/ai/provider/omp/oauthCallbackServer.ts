// info OAuth 本机回调服务：仅绑 127.0.0.1、随机端口、单次有效、伪造 state 继续等待

import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import {
  awaitOmpOAuthCallback,
  resolveOmpOAuthCallback,
  type OmpOAuthCallbackWaitResult,
} from './oauthFlow';

// info 仅绑定 IPv4 回环地址，避免暴露到其他网卡
const LOOPBACK_HOST = '127.0.0.1';

// info 默认回调路径
const DEFAULT_CALLBACK_PATH = '/callback';

// info 启动回调服务入参
export interface StartOmpOAuthCallbackServerInput {
  // info 期望的防 CSRF state
  expectedState: string;
  // info 回调路径（缺省 /callback）
  callbackPath?: string;
  // info 回调端口（缺省 0，即随机端口）
  callbackPort?: number;
  // info 等待超时毫秒
  timeoutMs?: number;
  // info 调用方取消信号
  signal?: AbortSignal;
}

// info 回调服务句柄
export interface OmpOAuthCallbackServer {
  // info 交给浏览器授权请求的 redirect_uri
  redirectUri: string;
  // info 等待真实回调并给出判定结果
  wait: () => Promise<OmpOAuthCallbackWaitResult>;
  // info 关闭监听器（幂等）
  close: () => Promise<void>;
}

// info 规范化回调路径：确保以 / 开头
function normalizePath(path: string | undefined): string {
  const trimmed = typeof path === 'string' ? path.trim() : '';
  if (!trimmed) {
    return DEFAULT_CALLBACK_PATH;
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

// info 写入纯文本响应并结束请求
function respond(
  response: ServerResponse,
  status: number,
  message: string,
): void {
  response.statusCode = status;
  response.setHeader('Content-Type', 'text/plain; charset=utf-8');
  response.end(message);
}

// info 关闭服务并等待句柄释放
function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    if (!server.listening) {
      resolve();
      return;
    }
    server.close(() => resolve());
    // info 关闭空闲的 keep-alive 连接，避免 close 回调被挂起
    server.closeIdleConnections();
  });
}

// info 监听端口（失败时关闭服务并抛错）
function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error): void => {
      server.off('listening', onListening);
      void closeServer(server);
      reject(error);
    };
    const onListening = (): void => {
      server.off('error', onError);
      const address = server.address();
      if (!address || typeof address === 'string') {
        void closeServer(server);
        reject(new Error('OAuth callback server bound without a TCP port'));
        return;
      }
      resolve(address.port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, LOOPBACK_HOST);
  });
}

// info 判断回调是否为伪造（state 不匹配或缺少授权码）：不结束真实等待
function isForgedCallback(result: ReturnType<typeof resolveOmpOAuthCallback>): boolean {
  if (result.kind === 'ignored') {
    return true;
  }
  return (
    result.kind === 'failed' &&
    (result.code === 'state_mismatch' || result.code === 'missing_code')
  );
}

/**
 * 启动本机回调服务。
 * @param input 启动参数
 * @returns 含 redirectUri/wait/close 的句柄
 */
export async function startOmpOAuthCallbackServer(
  input: StartOmpOAuthCallbackServerInput,
): Promise<OmpOAuthCallbackServer> {
  const callbackPath = normalizePath(input.callbackPath);
  const server = createServer();
  // info 真实回调解码后 resolve；伪造回调不触发
  let resolveGenuine: ((rawQuery: string) => void) | undefined;
  let settled = false;
  const genuinePromise = new Promise<string>((resolve) => {
    resolveGenuine = resolve;
  });

  // info 处理每个回调请求：仅真实回调落定，伪造回调返回 400 后继续等待
  const onRequest = (request: IncomingMessage, response: ServerResponse): void => {
    let requestUrl: URL;
    try {
      requestUrl = new URL(request.url ?? '/', `http://${LOOPBACK_HOST}`);
    } catch {
      respond(response, 400, 'Bad Request');
      return;
    }
    if (requestUrl.pathname !== callbackPath) {
      respond(response, 404, 'Not Found');
      return;
    }
    if (settled) {
      respond(response, 410, 'OAuth callback already used');
      return;
    }
    const rawQuery = requestUrl.search;
    const result = resolveOmpOAuthCallback(rawQuery, input.expectedState);
    if (isForgedCallback(result)) {
      respond(response, 400, 'Invalid OAuth callback');
      return;
    }
    settled = true;
    if (result.kind === 'ok') {
      respond(response, 200, 'Sign-in complete. You can close this window.');
    } else if (result.kind === 'canceled') {
      respond(response, 200, 'Sign-in canceled. You can close this window.');
    } else {
      respond(response, 500, 'Sign-in failed. You can close this window.');
    }
    resolveGenuine?.(rawQuery);
  };

  server.on('request', onRequest);
  const port = await listen(server, input.callbackPort ?? 0);
  const redirectUri = `http://${LOOPBACK_HOST}:${port}${callbackPath}`;

  return {
    redirectUri,
    wait: () =>
      awaitOmpOAuthCallback(genuinePromise, input.expectedState, {
        ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
        ...(input.signal ? { signal: input.signal } : {}),
      }),
    close: () => {
      server.off('request', onRequest);
      return closeServer(server);
    },
  };
}
