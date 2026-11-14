import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  DOWNLOAD_BRIDGE_WS_PROTOCOL,
  WS_AUTH_TIMEOUT_MS,
  WS_HEARTBEAT_MS,
} from './constants';
import type { BridgeConnectionRegistry } from './connectionRegistry';
import { isBridgeError } from './errors';
import {
  isClientOriginValid,
  isExtensionOrigin,
  isValidHostHeader,
} from './security';
import type { TrustedClientStore } from './tokenStore';
import type { DownloadSubmitResult, StoredTrustedClient } from './types';

/** WebSocket 附加配置 */
export interface AttachBridgeWebSocketOptions {
  /** HTTP 服务 */
  server: Server;
  /** 令牌存储 */
  store: TrustedClientStore;
  /** 连接注册表 */
  registry: BridgeConnectionRegistry;
  /** 获取监听端口 */
  getPort: () => number | null;
  /** 已认证客户端的下载提交器 */
  submit?: (
    client: StoredTrustedClient,
    payload: Record<string, unknown>,
  ) => Promise<DownloadSubmitResult>;
}

/** WebSocket 提交消息 */
interface SubmitMessage {
  /** 消息类型 */
  type: 'submit';
  /** 请求标识 */
  requestId: string;
  /** 下载内容 */
  payload: Record<string, unknown>;
}

/**
 * 判断提交消息是否合法
 * @param value 解析后的值
 * @returns 是否合法
 */
const isSubmitMessage = (value: unknown): value is SubmitMessage => {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'submit' &&
    typeof record.requestId === 'string' &&
    record.requestId.length > 0 &&
    record.requestId.length <= 128 &&
    Boolean(record.payload) &&
    typeof record.payload === 'object' &&
    !Array.isArray(record.payload)
  );
};

/** 鉴权消息 */
interface AuthMessage {
  /** 消息类型 */
  type: 'auth';
  /** 令牌明文 */
  token: string;
}

/**
 * 判断消息是否为鉴权消息
 * @param value 解析后的值
 * @returns 是否合法
 */
const isAuthMessage = (value: unknown): value is AuthMessage => {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'auth' &&
    typeof record.token === 'string' &&
    record.token.length > 0 &&
    record.token.length <= 128
  );
};

/**
 * 附加 WebSocket 服务
 * @param options 配置
 * @returns 关闭函数
 */
export const attachBridgeWebSocket = (
  options: AttachBridgeWebSocketOptions,
): (() => void) => {
  const { server, store, registry, getPort } = options;
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 256 * 1024,
    handleProtocols: (protocols) =>
      protocols.has(DOWNLOAD_BRIDGE_WS_PROTOCOL)
        ? DOWNLOAD_BRIDGE_WS_PROTOCOL
        : false,
  });

  /**
   * 处理升级请求
   * @param req 请求
   * @param socket 套接字
   * @param head 首包
   */
  const handleUpgrade = (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): void => {
    const port = getPort();
    const origin = req.headers.origin;
    const protocolHeader = req.headers['sec-websocket-protocol'] ?? '';
    if (
      port === null ||
      req.url !== '/ws' ||
      !isValidHostHeader(req.headers.host, port) ||
      !origin ||
      !isExtensionOrigin(origin) ||
      !String(protocolHeader)
        .split(',')
        .map((item) => item.trim())
        .includes(DOWNLOAD_BRIDGE_WS_PROTOCOL)
    ) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  };

  server.on('upgrade', handleUpgrade);

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const origin = req.headers.origin;
    let clientId: string | undefined;
    let authedClient: StoredTrustedClient | undefined;
    let heartbeat: NodeJS.Timeout | undefined;
    const alive = { value: true };

    /** 清理连接资源 */
    const cleanup = (): void => {
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = undefined;
      }
      if (clientId) {
        registry.remove(clientId, ws);
      }
    };

    const authTimer = setTimeout(() => {
      ws.close(4008, 'auth-timeout');
    }, WS_AUTH_TIMEOUT_MS);

    ws.on('pong', () => {
      alive.value = true;
    });

    /**
     * 处理已认证连接的提交消息
     * @param raw 原始消息
     * @param client 已认证客户端
     */
    const handleAuthenticatedMessage = async (
      raw: Buffer | ArrayBuffer | Buffer[],
      client: StoredTrustedClient,
    ): Promise<void> => {
      let message: unknown;
      try {
        message = JSON.parse(String(raw));
      } catch {
        ws.send(JSON.stringify({ type: 'error', code: 'invalid-message' }));
        return;
      }
      if (!isSubmitMessage(message)) {
        ws.send(JSON.stringify({ type: 'error', code: 'invalid-message' }));
        return;
      }
      if (!options.submit) {
        ws.send(
          JSON.stringify({
            type: 'submitResult',
            requestId: message.requestId,
            ok: false,
            reason: 'bridge-unavailable',
          }),
        );
        return;
      }
      try {
        const result = await options.submit(client, message.payload);
        ws.send(
          JSON.stringify({
            type: 'submitResult',
            requestId: message.requestId,
            ok: true,
            result,
          }),
        );
      } catch (error) {
        const bridgeError = isBridgeError(error) ? error : null;
        ws.send(
          JSON.stringify({
            type: 'submitResult',
            requestId: message.requestId,
            ok: false,
            reason: bridgeError?.reason ?? 'protocol',
            status: bridgeError?.statusCode ?? 400,
            message: bridgeError?.message ?? '提交失败',
          }),
        );
      }
    };

    ws.on('message', (raw) => {
      if (authedClient) {
        void handleAuthenticatedMessage(raw, authedClient);
        return;
      }
      let message: unknown;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        ws.close(4002, 'invalid-message');
        return;
      }
      if (!isAuthMessage(message)) {
        ws.close(4002, 'invalid-message');
        return;
      }
      const client = store.findByToken(message.token);
      if (!client) {
        ws.send(JSON.stringify({ type: 'authError', reason: 'invalid-token' }));
        ws.close(4001, 'invalid-token');
        return;
      }
      if (
        !isClientOriginValid({
          origin,
          browser: client.browser,
          extensionId: client.extensionId,
          storedOrigin: client.origin,
        })
      ) {
        ws.send(JSON.stringify({ type: 'authError', reason: 'origin-rejected' }));
        ws.close(4003, 'origin-rejected');
        return;
      }
      clientId = client.id;
      authedClient = client;
      clearTimeout(authTimer);
      registry.add(client.id, ws);
      void store.touch(client.id).catch(() => undefined);
      ws.send(
        JSON.stringify({
          type: 'authOk',
          clientId: client.id,
          protocolVersion: 1,
        }),
      );
      heartbeat = setInterval(() => {
        if (!alive.value) {
          ws.terminate();
          return;
        }
        alive.value = false;
        ws.ping();
      }, WS_HEARTBEAT_MS);
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      cleanup();
    });
    ws.on('error', () => {
      cleanup();
    });
  });

  return () => {
    server.off('upgrade', handleUpgrade);
    wss.clients.forEach((client) => client.terminate());
    wss.close();
  };
};
