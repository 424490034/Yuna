import { lstat } from 'node:fs/promises';
import { createConnection, isIP } from 'node:net';
import path from 'node:path';

/** DSM 会话上下文，由受信网关提供 */
export interface DsmContext {
  /** DSM 会话 Cookie */
  cookie: string;
  /** 客户端地址 */
  remoteAddress: string;
  /** DSM 服务地址 */
  serverAddress: string;
  /** DSM 服务端口 */
  serverPort: number;
  /** 请求协议 */
  scheme: 'http' | 'https';
  /** 请求 Host */
  host?: string;
  /** 客户端 UA */
  userAgent?: string;
}

/** DSM 固定只读请求 */
export type DsmRequest =
  | { kind: 'bootstrap' }
  | { kind: 'session' }
  | { kind: 'account'; username: string }
  | { kind: 'file'; path: string };

/** DSM 请求函数 */
export type DsmApi = (
  context: DsmContext,
  request: DsmRequest,
  token?: string,
  signal?: AbortSignal,
) => Promise<unknown>;

/** DSM API 选项 */
export interface CreateDsmApiOptions {
  /** SCGI 套接字路径 */
  socketPath: string;
  /** 请求超时（毫秒） */
  timeoutMs?: number;
}

/** 默认超时 */
const DEFAULT_TIMEOUT_MS = 2500;

/** 响应大小上限 */
const MAX_RESPONSE_BYTES = 128 * 1024;

/**
 * 判断值是否为普通对象
 * @param value 原始值
 * @returns 是否对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 校验 DSM 账号名
 * @param value 原始值
 * @returns 是否合法
 */
export const isValidDsmUsername = (value: string): boolean => {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code <= 0x1f || code === 0x7f) {
      return false;
    }
  }
  return (
    value.length > 0 &&
    value.length <= 128 &&
    !/[\s:[\]\\/]/.test(value) &&
    !value.startsWith('-')
  );
};

/**
 * 校验 DSM 路径，必须是卷路径且无相对片段
 * @param value 原始值
 * @returns 是否合法
 */
export const isValidDsmVirtualPath = (value: string): boolean => {
  if (!/^\/[^/]+(?:\/.*)?$/.test(value) || value.includes('\0')) {
    return false;
  }
  return !value
    .split('/')
    .slice(1)
    .some((segment) => !segment || segment === '.' || segment === '..');
};

/**
 * 构造 DSM SCGI 请求负载
 * @param context 会话上下文
 * @param request 请求
 * @param token CSRF 令牌
 * @returns SCGI 负载
 */
export const buildDsmScgiPayload = (
  context: DsmContext,
  request: DsmRequest,
  token?: string,
): Buffer => {
  const bootstrap = request.kind === 'bootstrap';
  const script = bootstrap ? '/webman/login.cgi' : '/webapi/entry.cgi';
  let params: Record<string, string>;
  switch (request.kind) {
    case 'bootstrap':
      params = {};
      break;
    case 'session':
      params = { api: 'SYNO.Core.NormalUser', version: '1', method: 'get' };
      break;
    case 'account':
      if (!isValidDsmUsername(request.username)) {
        throw new Error('DSM 账号名非法');
      }
      params = {
        api: 'SYNO.Core.User',
        version: '1',
        method: 'get',
        name: request.username,
        type: 'local',
        additional: '["expired"]',
      };
      break;
    case 'file':
      if (!isValidDsmVirtualPath(request.path)) {
        throw new Error('DSM 路径非法');
      }
      params = {
        api: 'SYNO.FileStation.List',
        version: '2',
        method: 'getinfo',
        path: JSON.stringify([request.path]),
        additional: '["real_path","perm"]',
      };
      break;
    default:
      throw new Error('不支持的 DSM 请求');
  }
  const csrf = bootstrap ? undefined : token?.trim();
  if (!bootstrap && !csrf) {
    throw new Error('DSM 请求缺少 CSRF 令牌');
  }
  const body = Buffer.from(new URLSearchParams(params).toString());
  const headerValues: Record<string, string> = {
    CONTENT_LENGTH: String(body.length),
    SCGI: '1',
    REQUEST_METHOD: bootstrap ? 'GET' : 'POST',
    SCRIPT_FILENAME: `/usr/syno/synoman${script}`,
    SCRIPT_NAME: script,
    REQUEST_URI: script,
    DOCUMENT_URI: script,
    DOCUMENT_ROOT: '/usr/syno/synoman',
    QUERY_STRING: '',
    CONTENT_TYPE: 'application/x-www-form-urlencoded',
    SERVER_PROTOCOL: 'HTTP/1.1',
    GATEWAY_INTERFACE: 'CGI/1.1',
    REQUEST_SCHEME: context.scheme,
    HTTPS: context.scheme === 'https' ? 'on' : '',
    REMOTE_ADDR: context.remoteAddress,
    REMOTE_PORT: '0',
    SERVER_ADDR: context.serverAddress,
    SERVER_PORT: String(context.serverPort),
    HTTP_HOST: context.host || context.serverAddress,
    HTTP_COOKIE: context.cookie,
    HTTP_USER_AGENT: context.userAgent || '',
  };
  if (csrf) {
    headerValues.HTTP_X_SYNO_TOKEN = csrf;
  }
  const header = Buffer.from(
    `${Object.entries(headerValues).flat().join('\0')}\0`,
  );
  return Buffer.concat([
    Buffer.from(`${header.length}:`),
    header,
    Buffer.from(','),
    body,
  ]);
};

/**
 * 解析 DSM SCGI 响应
 * @param bytes 原始响应
 * @returns JSON 数据
 */
export const parseDsmScgiResponse = (bytes: Buffer): unknown => {
  const offset = bytes.indexOf('\r\n\r\n');
  if (offset < 0 || offset > 16 * 1024) {
    throw new Error('DSM 响应头非法');
  }
  const headers = bytes.subarray(0, offset).toString('utf8');
  const statuses = [
    ...headers.matchAll(/^Status:\s*(\d{3})(?:\s[^\r\n]*)?\r?$/gim),
  ];
  if (statuses.length > 1 || (statuses.length === 1 && statuses[0][1] !== '200')) {
    throw new Error('DSM 响应状态非法');
  }
  if (/^Transfer-Encoding:/im.test(headers)) {
    throw new Error('DSM 响应头非法');
  }
  const body = bytes.subarray(offset + 4);
  const lengths = [...headers.matchAll(/^Content-Length:\s*(\d+)\s*$/gim)];
  if (
    lengths.length > 1 ||
    (lengths.length === 1 && Number(lengths[0][1]) !== body.length)
  ) {
    throw new Error('DSM 响应长度非法');
  }
  const parsed: unknown = JSON.parse(body.toString('utf8'));
  return parsed;
};

/**
 * 校验 DSM 套接字权限
 * @param socketPath 套接字路径
 */
const assertTrustedSocket = async (socketPath: string): Promise<void> => {
  const [socket, parent] = await Promise.all([
    lstat(socketPath),
    lstat(path.dirname(socketPath)),
  ]);
  if (
    !socket.isSocket() ||
    socket.isSymbolicLink() ||
    ![0, 1023].includes(socket.uid) ||
    (socket.mode & 0o007) !== 0 ||
    !parent.isDirectory() ||
    parent.uid !== 0 ||
    (parent.mode & 0o022) !== 0
  ) {
    throw new Error('DSM 套接字来源不受信');
  }
};

/**
 * 创建 DSM SCGI 客户端
 * @param options 选项
 * @returns DSM API
 */
export const createDsmApi = (options: CreateDsmApiOptions): DsmApi => {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return (context, request, token, signal) =>
    new Promise((resolve, reject) => {
      let settled = false;
      let socket: ReturnType<typeof createConnection> | undefined;
      /** 结束请求 */
      const finish = (error?: unknown, value?: unknown): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        socket?.destroy();
        if (error) {
          reject(error instanceof Error ? error : new Error('DSM 请求失败'));
          return;
        }
        resolve(value);
      };
      /** 中止请求 */
      const abort = (): void => finish(new Error('DSM 请求已取消'));
      const timer = setTimeout(() => abort(), timeoutMs);
      if (signal?.aborted) {
        abort();
        return;
      }
      signal?.addEventListener('abort', abort, { once: true });
      void assertTrustedSocket(options.socketPath)
        .then(() => {
          if (settled) {
            return;
          }
          let payload: Buffer;
          try {
            payload = buildDsmScgiPayload(context, request, token);
          } catch (error) {
            finish(error);
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          socket = createConnection(options.socketPath);
          socket.on('connect', () => {
            socket?.write(payload);
          });
          socket.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_RESPONSE_BYTES) {
              finish(new Error('DSM 响应过大'));
              return;
            }
            chunks.push(chunk);
          });
          socket.on('error', (error) => finish(error));
          socket.on('end', () => {
            try {
              finish(undefined, parseDsmScgiResponse(Buffer.concat(chunks)));
            } catch (error) {
              finish(error);
            }
          });
        })
        .catch((error: unknown) => finish(error));
    });
};

/**
 * 校验 DSM 上下文对象
 * @param value 原始值
 * @returns 上下文或 null
 */
export const parseDsmContext = (value: unknown): DsmContext | null => {
  if (!isRecord(value)) {
    return null;
  }
  if (
    typeof value.cookie !== 'string' ||
    !value.cookie ||
    typeof value.remoteAddress !== 'string' ||
    isIP(value.remoteAddress) === 0 ||
    typeof value.serverAddress !== 'string' ||
    isIP(value.serverAddress) === 0 ||
    typeof value.serverPort !== 'number' ||
    !Number.isInteger(value.serverPort) ||
    value.serverPort < 1 ||
    value.serverPort > 65535 ||
    (value.scheme !== 'http' && value.scheme !== 'https')
  ) {
    return null;
  }
  const context: DsmContext = {
    cookie: value.cookie,
    remoteAddress: value.remoteAddress,
    serverAddress: value.serverAddress,
    serverPort: value.serverPort,
    scheme: value.scheme,
  };
  if (typeof value.host === 'string') {
    context.host = value.host;
  }
  if (typeof value.userAgent === 'string') {
    context.userAgent = value.userAgent;
  }
  return context;
};
