// 测试客户端的 WebSocket 建立与拒绝辅助

import { WebSocket } from 'ws';
import { BRIDGE_SUBPROTOCOL } from '../../protocol';
import { MessageQueue } from './bridgeMessageQueue';

/** WebSocket 连接选项 */
export interface BridgeSocketOptions {
  /** 监听端口 */
  port: number;
  /** 请求路径 */
  path: string;
  /** 扩展来源 */
  origin: string;
  /** 附加请求头 */
  headers?: Record<string, string>;
  /** 是否携带子协议 */
  offerProtocol?: boolean;
}

/** 已打开且已开始收集消息的连接 */
export interface OpenedBridgeSocket {
  /** WebSocket 连接 */
  ws: WebSocket;
  /** 消息队列 */
  queue: MessageQueue;
}

/** 创建 WebSocket 实例 */
const createSocket = (options: BridgeSocketOptions): WebSocket => {
  const protocols =
    options.offerProtocol === false ? undefined : BRIDGE_SUBPROTOCOL;
  return new WebSocket(
    `ws://127.0.0.1:${options.port}${options.path}`,
    protocols,
    { origin: options.origin, headers: options.headers },
  );
};

/** 建立桥 WebSocket */
export const openBridgeSocket = (
  options: BridgeSocketOptions,
): Promise<WebSocket> =>
  new Promise<WebSocket>((resolve, reject) => {
    const ws = createSocket(options);
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error('连接超时'));
    }, 5000);
    ws.once('open', () => {
      clearTimeout(timer);
      resolve(ws);
    });
    ws.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    ws.once('unexpected-response', (_req, response) => {
      clearTimeout(timer);
      response.resume();
      ws.terminate();
      reject(new Error(`升级被拒绝：${response.statusCode ?? 0}`));
    });
  });

/** 建立连接并在打开前开始收集消息 */
export const openBridgeClientSocket = (
  options: BridgeSocketOptions,
): Promise<OpenedBridgeSocket> =>
  new Promise<OpenedBridgeSocket>((resolve, reject) => {
    const ws = createSocket(options);
    const queue = new MessageQueue(ws);
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error('连接超时'));
    }, 5000);
    ws.once('open', () => {
      clearTimeout(timer);
      resolve({ ws, queue });
    });
    ws.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    ws.once('unexpected-response', (_req, response) => {
      clearTimeout(timer);
      response.resume();
      ws.terminate();
      reject(new Error(`升级被拒绝：${response.statusCode ?? 0}`));
    });
  });

/** 断言升级被拒绝并返回状态码 */
export const rejectBridgeSocket = (
  options: BridgeSocketOptions,
): Promise<number> =>
  new Promise<number>((resolve, reject) => {
    const ws = createSocket(options);
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error('等待拒绝超时'));
    }, 5000);
    ws.once('unexpected-response', (_req, response) => {
      clearTimeout(timer);
      response.resume();
      ws.terminate();
      resolve(response.statusCode ?? 0);
    });
    ws.once('open', () => {
      clearTimeout(timer);
      ws.close();
      reject(new Error('连接未被拒绝'));
    });
    ws.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
