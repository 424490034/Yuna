import crypto from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import {
  DOWNLOAD_BRIDGE_WS_PROTOCOL,
  WS_AUTH_TIMEOUT_MS,
  WS_HEARTBEAT_MS,
} from './constants';
import type { BridgeConnectionRegistry } from './connectionRegistry';
import { isExtensionOrigin, isValidHostHeader } from './security';
import type { TrustedClientStore } from './tokenStore';
import { Mbp1LimitError, Mbp1ViolationError } from './mbp1Envelope';
import type { DownloadSubmitResult, StoredTrustedClient } from './types';
import { ServerSecureHandshake } from './wsSecureHandshake';
import { processSecureMessage } from './wsSecureSubmit';
import {
  SecureFailureTracker,
  WS_CLOSE_CODES,
  WS_SECURE_SUBPROTOCOL,
  type WsCloseInfo,
} from './wsSecureFrames';
/** 安全层可调参数 */
export interface BridgeWebSocketSecureOptions {
  now?: () => number;
  challengeTtlMs?: number;
  maxFramesPerKey?: number;
  maxClockSkewMs?: number;
  instanceId?: string;
}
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
  /** 安全层参数 */
  secure?: BridgeWebSocketSecureOptions;
}
/** 将 ws 原始数据归一化为 Buffer */
const toBuffer = (
  raw: RawData,
): Buffer => {
  if (Buffer.isBuffer(raw)) {
    return raw;
  }
  if (Array.isArray(raw)) {
    return Buffer.concat(raw);
  }
  return Buffer.from(raw);
};
/** 附加安全 WebSocket 服务 */
export const attachBridgeWebSocket =
  (options: AttachBridgeWebSocketOptions): (() => void) => {
    const { server, store, registry, getPort } = options;
    const secure = options.secure ?? {};
    const instanceId = secure.instanceId ?? crypto.randomUUID();
    const failures = new SecureFailureTracker(secure.now);
    const wss = new WebSocketServer({
      noServer: true,
      maxPayload: 256 * 1024,
      handleProtocols: (protocols) =>
        protocols.has(WS_SECURE_SUBPROTOCOL) ? WS_SECURE_SUBPROTOCOL : false,
    });
    /** 处理升级请求 */
    const handleUpgrade = (
      req: IncomingMessage,
      socket: Duplex,
      head: Buffer,
    ): void => {
      const port = getPort();
      const origin = req.headers.origin;
      const offered = String(req.headers['sec-websocket-protocol'] ?? '')
        .split(',')
        .map((item) => item.trim());
      if (
        port === null ||
        req.url !== '/ws' ||
        !isValidHostHeader(req.headers.host, port) ||
        !origin ||
        !isExtensionOrigin(origin)
      ) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      if (!offered.includes(WS_SECURE_SUBPROTOCOL)) {
        const legacy = offered.includes(DOWNLOAD_BRIDGE_WS_PROTOCOL);
        const code = legacy ? 'legacy-protocol-rejected' : 'protocol-required';
        socket.write(
          `HTTP/1.1 403 Forbidden\r\nX-Yuna-Bridge-Error: ${code}\r\n` +
            'Connection: close\r\nContent-Length: 0\r\n\r\n',
        );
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
      const handshake = new ServerSecureHandshake({
        ...secure,
        origin,
        instanceId,
        resolveClient: (id) => store.findById(id),
        failures,
      });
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
      /** 发送 JSON 文本帧 */
      const sendJson = (frame: unknown): void => {
        if (ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify(frame));
        }
      };
      /** 发送稳定错误帧并关闭 */
      const reject = (info: WsCloseInfo): void => {
        sendJson({
          type: 'secureError',
          code: info.reason,
          reason: info.reason,
        });
        ws.close(info.code, info.reason);
      };
      const authTimer = setTimeout(() => {
        ws.close(
          WS_CLOSE_CODES.authTimeout.code,
          WS_CLOSE_CODES.authTimeout.reason,
        );
      }, WS_AUTH_TIMEOUT_MS);
      ws.on('pong', () => {
        alive.value = true;
      });
      /** 发送完响应后判断是否需要换钥 */
      const closeForRotation = (): void => {
        if (handshake.rotationDue) {
          ws.close(
            WS_CLOSE_CODES.rekeyRequired.code,
            WS_CLOSE_CODES.rekeyRequired.reason,
          );
        }
      };
      ws.on('message', (raw, isBinary) => {
        void (async () => {
          if (!authedClient) {
            if (isBinary) {
              reject(WS_CLOSE_CODES.invalidHandshake);
              return;
            }
            const outcome = await handshake.handleText(
              toBuffer(raw).toString('utf8'),
            );
            if (outcome.reply) {
              sendJson(outcome.reply);
            }
            if (outcome.close) {
              reject(outcome.close);
              return;
            }
            if (outcome.authenticated) {
              const client = handshake.clientInfo;
              if (!client) {
                reject(WS_CLOSE_CODES.invalidHandshake);
                return;
              }
              authedClient = client;
              clientId = client.id;
              clearTimeout(authTimer);
              registry.add(client.id, ws);
              void store.touch(client.id).catch(() => undefined);
              heartbeat = setInterval(() => {
                if (!alive.value) {
                  ws.terminate();
                  return;
                }
                alive.value = false;
                ws.ping();
              }, WS_HEARTBEAT_MS);
            }
            return;
          }
          if (!isBinary) {
            reject(WS_CLOSE_CODES.legacyProtocol);
            return;
          }
          const opened = handshake.handleBinary(toBuffer(raw));
          if (opened.close) {
            reject(opened.close);
            return;
          }
          if (opened.plaintext && authedClient) {
            const responses = await processSecureMessage({
              handshake,
              client: authedClient,
              submit: options.submit,
              plaintext: opened.plaintext,
            });
            responses.forEach((frame) => ws.send(frame));
            closeForRotation();
          }
      })().catch((error: unknown) => {
        if (error instanceof Mbp1LimitError) {
          reject(WS_CLOSE_CODES.rekeyRequired);
          return;
        }
        reject(
          error instanceof Mbp1ViolationError
            ? WS_CLOSE_CODES.envelopeViolation
            : WS_CLOSE_CODES.invalidHandshake,
        );
      });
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
