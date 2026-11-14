import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';
import type {
  IncomingMessage,
  Server,
  ServerResponse,
} from 'node:http';
import { connect } from 'node:net';
import type { Socket } from 'node:net';
import type { Duplex } from 'node:stream';

/** SOCKS5 协议版本 */
const SOCKS_VERSION = 0x05;
/** 无需认证 */
const AUTH_NONE = 0x00;
/** 用户名密码认证 */
const AUTH_PASSWORD = 0x02;
/** 无可用认证方式 */
const AUTH_UNSUPPORTED = 0xff;
/** CONNECT 命令 */
const COMMAND_CONNECT = 0x01;
/** IPv4 地址类型 */
const ADDRESS_IPV4 = 0x01;
/** 域名地址类型 */
const ADDRESS_DOMAIN = 0x03;
/** IPv6 地址类型 */
const ADDRESS_IPV6 = 0x04;
/** 桥接监听地址 */
const LOOPBACK_HOST = '127.0.0.1';

/** SOCKS5 代理配置 */
export interface Socks5ProxyOptions {
  /** SOCKS5 主机 */
  host: string;
  /** SOCKS5 端口 */
  port: number;
  /** 用户名 */
  username: string;
  /** 密码 */
  password: string;
}

/** 桥接认证凭据 */
export interface Socks5BridgeCredentials {
  /** 用户名 */
  username: string;
  /** 密码 */
  password: string;
}

/** 桥接状态 */
export interface Socks5BridgeStatus {
  /** 是否运行中 */
  running: boolean;
  /** 本地端口 */
  port: number;
  /** 本地代理地址 */
  proxyUrl: string;
  /** 上游地址 */
  upstream: string;
  /** 最近错误 */
  lastError: string;
  /** 活跃连接数 */
  connections: number;
}

/** 状态监听器 */
export type Socks5BridgeStatusListener = (status: Socks5BridgeStatus) => void;

/** SOCKS5 响应错误文案 */
const REPLY_MESSAGES: Record<number, string> = {
  0x01: 'SOCKS5 服务器故障',
  0x02: 'SOCKS5 连接被规则拒绝',
  0x03: 'SOCKS5 网络不可达',
  0x04: 'SOCKS5 主机不可达',
  0x05: 'SOCKS5 目标拒绝连接',
  0x06: 'SOCKS5 连接超时',
  0x07: 'SOCKS5 不支持该命令',
  0x08: 'SOCKS5 不支持该地址类型',
};

/**
 * 解析 SOCKS5 代理地址
 * @param proxyUrl 代理地址
 * @returns 代理配置，非 SOCKS5 时返回 null
 */
export const parseSocks5ProxyUrl = (
  proxyUrl: string,
): Socks5ProxyOptions | null => {
  try {
    const url = new URL(proxyUrl);
    if (url.protocol !== 'socks5:' && url.protocol !== 'socks5h:') {
      return null;
    }
    if (!url.hostname || !url.port) {
      return null;
    }
    return {
      host: url.hostname,
      port: Number(url.port),
      username: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
    };
  } catch {
    return null;
  }
};

/**
 * 判断是否为 SOCKS5 代理地址
 * @param proxyUrl 代理地址
 * @returns 是否为 SOCKS5
 */
export const isSocks5ProxyUrl = (proxyUrl: string): boolean =>
  parseSocks5ProxyUrl(proxyUrl) !== null;

/**
 * 读取指定字节数
 */
class SocketReader {
  /** 已缓冲数据 */
  private buffer = Buffer.alloc(0);
  /** 等待中的读取 */
  private pending:
    | {
        size: number;
        resolve: (value: Buffer) => void;
        reject: (error: Error) => void;
      }
    | undefined;

  /** 数据到达回调 */
  private readonly onData = (chunk: Buffer) => {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    this.flush();
  };

  /** 连接错误回调 */
  private readonly onError = (error: Error) => {
    this.fail(error);
  };

  /** 连接关闭回调 */
  private readonly onClose = () => {
    this.fail(new Error('SOCKS5 连接已关闭'));
  };

  /**
   * 构造读取器
   * @param socket 目标连接
   */
  constructor(private readonly socket: Socket) {
    socket.on('data', this.onData);
    socket.on('error', this.onError);
    socket.on('close', this.onClose);
  }

  /**
   * 读取指定字节数
   * @param size 字节数
   * @returns 数据
   */
  read(size: number): Promise<Buffer> {
    if (this.buffer.length >= size) {
      const result = this.buffer.subarray(0, size);
      this.buffer = this.buffer.subarray(size);
      return Promise.resolve(result);
    }
    return new Promise((resolve, reject) => {
      this.pending = { size, resolve, reject };
    });
  }

  /**
   * 释放读取器并返回剩余数据
   * @returns 剩余数据
   */
  detach(): Buffer {
    this.socket.off('data', this.onData);
    this.socket.off('error', this.onError);
    this.socket.off('close', this.onClose);
    const rest = this.buffer;
    this.buffer = Buffer.alloc(0);
    return rest;
  }

  /**
   * 填充等待中的读取
   */
  private flush() {
    const pending = this.pending;
    if (!pending || this.buffer.length < pending.size) {
      return;
    }
    const result = this.buffer.subarray(0, pending.size);
    this.buffer = this.buffer.subarray(pending.size);
    this.pending = undefined;
    pending.resolve(result);
  }

  /**
   * 失败并清理等待
   * @param error 错误
   */
  private fail(error: Error) {
    const pending = this.pending;
    this.pending = undefined;
    pending?.reject(error);
  }
}

/**
 * 建立到目标地址的 SOCKS5 连接
 * @param options SOCKS5 配置
 * @param host 目标主机
 * @param port 目标端口
 * @param timeoutMs 超时时间
 * @returns 已连接 Socket
 */
export const connectViaSocks5 = (
  options: Socks5ProxyOptions,
  host: string,
  port: number,
  timeoutMs = 15000,
): Promise<Socket> =>
  new Promise((resolve, reject) => {
    const socket = connect({
      host: options.host,
      port: options.port,
    });
    socket.setTimeout(timeoutMs);
    const reader = new SocketReader(socket);
    let settled = false;

    /** 完成连接 */
    const finish = (error?: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      socket.setTimeout(0);
      if (error) {
        reader.detach();
        socket.destroy();
        reject(error);
        return;
      }
      const rest = reader.detach();
      if (rest.length > 0) {
        socket.unshift(rest);
      }
      resolve(socket);
    };

    socket.once('timeout', () => {
      finish(new Error('SOCKS5 连接超时'));
    });
    socket.once('error', (error) => {
      finish(error);
    });

    /** 执行认证与连接握手 */
    const handshake = async () => {
      const methods = options.username
        ? [AUTH_NONE, AUTH_PASSWORD]
        : [AUTH_NONE];
      socket.write(
        Buffer.from([SOCKS_VERSION, methods.length, ...methods]),
      );

      const methodResponse = await reader.read(2);
      if (methodResponse[0] !== SOCKS_VERSION) {
        throw new Error('SOCKS5 服务器版本不匹配');
      }
      const method = methodResponse[1];
      if (method === AUTH_UNSUPPORTED) {
        throw new Error('SOCKS5 服务器不接受当前认证方式');
      }
      if (method === AUTH_PASSWORD) {
        const username = Buffer.from(options.username, 'utf8');
        const password = Buffer.from(options.password, 'utf8');
        if (username.length > 255 || password.length > 255) {
          throw new Error('SOCKS5 用户名或密码过长');
        }
        socket.write(
          Buffer.from([
            0x01,
            username.length,
            ...username,
            password.length,
            ...password,
          ]),
        );
        const authResponse = await reader.read(2);
        if (authResponse[1] !== 0x00) {
          throw new Error('SOCKS5 用户名或密码错误');
        }
      } else if (method !== AUTH_NONE) {
        throw new Error('SOCKS5 服务器返回未知认证方式');
      }

      const hostBuffer = Buffer.from(host, 'utf8');
      if (hostBuffer.length > 255) {
        throw new Error('SOCKS5 目标域名过长');
      }
      const portBuffer = Buffer.alloc(2);
      portBuffer.writeUInt16BE(port, 0);
      const isIpv4 = /^\d+\.\d+\.\d+\.\d+$/.test(host);
      const isIpv6 = host.includes(':');
      const requestParts: number[] = [
        SOCKS_VERSION,
        COMMAND_CONNECT,
        0x00,
        isIpv4 ? ADDRESS_IPV4 : isIpv6 ? ADDRESS_IPV6 : ADDRESS_DOMAIN,
      ];
      if (isIpv4) {
        requestParts.push(...host.split('.').map((item) => Number(item)));
      } else if (isIpv6) {
        throw new Error('SOCKS5 暂不支持 IPv6 字面地址');
      } else {
        requestParts.push(hostBuffer.length, ...hostBuffer);
      }
      socket.write(
        Buffer.concat([
          Buffer.from(requestParts),
          portBuffer,
        ]),
      );

      const connectResponse = await reader.read(4);
      if (connectResponse[0] !== SOCKS_VERSION) {
        throw new Error('SOCKS5 连接响应版本不匹配');
      }
      const reply = connectResponse[1];
      if (reply !== 0x00) {
        throw new Error(REPLY_MESSAGES[reply] ?? `SOCKS5 连接失败：${reply}`);
      }
      const addressType = connectResponse[3];
      if (addressType === ADDRESS_IPV4) {
        await reader.read(4 + 2);
      } else if (addressType === ADDRESS_IPV6) {
        await reader.read(16 + 2);
      } else if (addressType === ADDRESS_DOMAIN) {
        const length = await reader.read(1);
        await reader.read(length[0] + 2);
      } else {
        throw new Error('SOCKS5 返回未知地址类型');
      }
      finish();
    };

    void handshake().catch((error: unknown) => {
      finish(error as Error);
    });
  });

/**
 * 解析 Basic 代理认证
 * @param header 认证头
 * @returns 凭据
 */
const parseProxyAuthorization = (
  header: string | string[] | undefined,
): Socks5BridgeCredentials | null => {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value || !value.toLowerCase().startsWith('basic ')) {
    return null;
  }
  try {
    const decoded = Buffer.from(value.slice(6).trim(), 'base64').toString(
      'utf8',
    );
    const separator = decoded.indexOf(':');
    if (separator < 0) {
      return null;
    }
    return {
      username: decoded.slice(0, separator),
      password: decoded.slice(separator + 1),
    };
  } catch {
    return null;
  }
};

/**
 * 安全比较凭据
 * @param left 左侧
 * @param right 右侧
 * @returns 是否一致
 */
const safeEqual = (left: string, right: string): boolean => {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
};

/**
 * SOCKS5 到 HTTP 的本地桥接
 * 为不支持 SOCKS5 的下载引擎提供带认证的本地 HTTP 代理入口
 */
export default class Socks5Bridge {
  /** 本地 HTTP 代理服务 */
  private server: Server | undefined;
  /** 本地监听端口 */
  private port = 0;
  /** 当前 SOCKS5 配置 */
  private options: Socks5ProxyOptions | undefined;
  /** 本地认证凭据 */
  private credentials: Socks5BridgeCredentials | undefined;
  /** 活跃连接 */
  private sockets = new Set<Socket>();
  /** 最近错误 */
  private lastError = '';
  /** 状态监听器 */
  private statusListener: Socks5BridgeStatusListener | undefined;

  /**
   * 设置状态监听器
   * @param listener 监听器
   */
  setStatusListener(listener: Socks5BridgeStatusListener | undefined): void {
    this.statusListener = listener;
  }

  /**
   * 读取状态
   * @returns 桥接状态
   */
  getStatus(): Socks5BridgeStatus {
    return {
      running: Boolean(this.server),
      port: this.port,
      proxyUrl: this.server ? this.getProxyUrl() : '',
      upstream: this.options
        ? `${this.options.host}:${this.options.port}`
        : '',
      lastError: this.lastError,
      connections: this.sockets.size,
    };
  }

  /**
   * 启动本地桥接
   * @param proxyUrl SOCKS5 代理地址
   * @returns 本地 HTTP 代理地址
   */
  async start(proxyUrl: string): Promise<string> {
    const options = parseSocks5ProxyUrl(proxyUrl);
    if (!options) {
      throw new Error('无效的 SOCKS5 代理地址');
    }
    if (this.server) {
      // 端口保持不变，仅原子切换新连接的上游地址
      this.options = options;
      this.lastError = '';
      this.notifyStatus();
      return this.getProxyUrl();
    }

    this.options = options;
    this.credentials = {
      username: randomBytes(24).toString('base64url'),
      password: randomBytes(24).toString('base64url'),
    };
    const server = createServer((request, response) => {
      void this.handleRequest(request, response);
    });
    server.on('connect', (request, clientSocket, head) => {
      void this.handleConnect(request, clientSocket as Socket, head);
    });
    server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.once('close', () => {
        this.sockets.delete(socket);
        this.notifyStatus();
      });
      this.notifyStatus();
    });
    server.on('clientError', (_error, socket) => {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    });

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, LOOPBACK_HOST, () => {
        server.off('error', reject);
        resolve();
      });
    });

    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('SOCKS5 桥接端口监听失败');
    }
    this.server = server;
    this.port = address.port;
    this.lastError = '';
    this.notifyStatus();
    return this.getProxyUrl();
  }

  /**
   * 停止桥接并关闭本地连接
   */
  async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    this.options = undefined;
    this.credentials = undefined;
    this.port = 0;
    this.lastError = '';
    this.sockets.forEach((socket) => socket.destroy());
    this.sockets.clear();
    this.notifyStatus();
    if (!server) {
      return;
    }
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  /**
   * 获取本地 HTTP 代理地址
   * @returns 代理地址
   */
  getProxyUrl(): string {
    const credentials = this.credentials;
    if (!credentials) {
      return `http://${LOOPBACK_HOST}:${this.port}`;
    }
    const username = encodeURIComponent(credentials.username);
    const password = encodeURIComponent(credentials.password);
    return `http://${username}:${password}@${LOOPBACK_HOST}:${this.port}`;
  }

  /**
   * 判断代理认证是否通过
   * @param header 认证头
   * @returns 是否通过
   */
  private isAuthorized(header: string | string[] | undefined): boolean {
    const credentials = this.credentials;
    if (!credentials) {
      return false;
    }
    const parsed = parseProxyAuthorization(header);
    return Boolean(
      parsed &&
        safeEqual(parsed.username, credentials.username) &&
        safeEqual(parsed.password, credentials.password),
    );
  }

  /**
   * 记录桥接错误
   * @param error 错误
   */
  private recordError(error: unknown): void {
    this.lastError =
      error instanceof Error ? error.message : String(error);
    this.notifyStatus();
  }

  /**
   * 通知状态变化
   */
  private notifyStatus(): void {
    this.statusListener?.(this.getStatus());
  }

  /**
   * 处理普通 HTTP 代理请求
   * @param request 客户端请求
   * @param response 客户端响应
   */
  private async handleRequest(
    request: IncomingMessage,
    response: ServerResponse,
  ) {
    if (!this.isAuthorized(request.headers['proxy-authorization'])) {
      response.writeHead(407, {
        'Proxy-Authenticate': 'Basic realm="yuan-socks5-bridge"',
      });
      response.end('Proxy authentication required');
      return;
    }
    if (!this.options) {
      response.statusCode = 503;
      response.end('SOCKS5 bridge not ready');
      return;
    }
    const rawUrl = request.url ?? '';
    let target: URL;
    try {
      target = new URL(rawUrl);
    } catch {
      response.statusCode = 400;
      response.end('Absolute URL required');
      return;
    }
    if (target.protocol !== 'http:') {
      response.statusCode = 400;
      response.end('Only http proxy requests are supported');
      return;
    }

    try {
      const socket = await connectViaSocks5(
        this.options,
        target.hostname,
        Number(target.port || '80'),
      );
      this.sockets.add(socket);
      socket.once('close', () => this.sockets.delete(socket));

      const headers = { ...request.headers };
      delete headers['proxy-connection'];
      delete headers['proxy-authorization'];
      headers.host = target.host;

      const upstream = httpRequest(
        {
          host: target.hostname,
          port: Number(target.port || '80'),
          method: request.method,
          path: `${target.pathname}${target.search}`,
          headers,
          createConnection: () => socket,
        },
        (upstreamResponse) => {
          response.writeHead(
            upstreamResponse.statusCode ?? 502,
            upstreamResponse.headers,
          );
          upstreamResponse.pipe(response);
        },
      );
      upstream.on('error', (error) => {
        this.recordError(error);
        if (!response.headersSent) {
          response.statusCode = 502;
          response.end(error.message);
        }
      });
      request.pipe(upstream);
    } catch (error) {
      this.recordError(error);
      if (!response.headersSent) {
        response.statusCode = 502;
        response.end((error as Error).message);
      }
    }
  }

  /**
   * 处理 HTTPS CONNECT 隧道
   * @param request 客户端请求
   * @param clientSocket 客户端连接
   * @param head 首包剩余数据
   */
  private async handleConnect(
    request: IncomingMessage,
    clientSocket: Duplex,
    head: Buffer,
  ) {
    if (!this.isAuthorized(request.headers['proxy-authorization'])) {
      clientSocket.end(
        'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="yuan-socks5-bridge"\r\n\r\n',
      );
      return;
    }
    if (!this.options) {
      clientSocket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      return;
    }
    const [host, portText] = (request.url ?? '').split(':');
    const port = Number(portText || '443');
    if (!host || !Number.isFinite(port)) {
      clientSocket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }

    try {
      const socket = await connectViaSocks5(this.options, host, port);
      this.sockets.add(socket);
      socket.once('close', () => this.sockets.delete(socket));
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) {
        socket.write(head);
      }
      clientSocket.pipe(socket).pipe(clientSocket);
    } catch (error) {
      this.recordError(error);
      clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    }
  }
}
