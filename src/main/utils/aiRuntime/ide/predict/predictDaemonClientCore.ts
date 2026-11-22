/**
 * 本地预测 daemon 客户端核心：连接超时、请求超时、请求标识关联、断开拒绝与关闭。
 */

import net from 'node:net';

import {
  DEFAULT_MAX_LINE_BYTES,
  type PredictDaemonPayload,
  type PredictDaemonRequest,
  type PredictDaemonRequestId,
  type PredictDaemonResponse,
} from './predictDaemonProtocol';
import { extractPredictLines, parsePredictDaemonResponse } from './predictDaemonWire';

/** 默认连接超时（毫秒） */
export const DEFAULT_PREDICT_CONNECT_TIMEOUT_MS = 2_000;

/** 在途请求 */
interface PendingPredictRequest {
  /** 响应结算 */
  resolve: (response: PredictDaemonResponse) => void;
  /** 失败结算 */
  reject: (error: Error) => void;
  /** 超时定时器 */
  timer: NodeJS.Timeout;
}

/** 客户端选项 */
export interface PredictDaemonClientOptions {
  /** daemon 端点 */
  endpoint: string;
  /** 连接超时（毫秒） */
  connectTimeoutMs?: number;
  /** 单请求超时（毫秒） */
  requestTimeoutMs?: number;
  /** 单行字节上限 */
  maxLineBytes?: number;
}

/** 客户端句柄 */
export interface PredictDaemonClient {
  /** daemon 端点 */
  readonly endpoint: string;
  /** 发送请求并等待对应响应 */
  request: (payload: PredictDaemonPayload) => Promise<PredictDaemonResponse>;
  /** 关闭连接并拒绝在途请求 */
  close: () => void;
  /** 连接是否已关闭 */
  isClosed: () => boolean;
}

/**
 * 建立到 daemon 的连接。
 * @param options 客户端选项
 * @returns 客户端句柄
 */
export async function connectPredictDaemonClient(
  options: PredictDaemonClientOptions,
): Promise<PredictDaemonClient> {
  /** 连接超时 */
  const connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_PREDICT_CONNECT_TIMEOUT_MS;
  /** 请求超时 */
  const requestTimeoutMs = options.requestTimeoutMs ?? 5_000;
  /** 单行字节上限 */
  const maxLineBytes = options.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES;
  /** 底层连接 */
  const socket = await new Promise<net.Socket>((resolve, reject) => {
    /** 待连接套接字 */
    const client = net.createConnection(options.endpoint);
    /** 连接超时定时器 */
    const timer = setTimeout(() => {
      client.destroy();
      reject(new Error(`predict daemon connect timed out after ${connectTimeoutMs}ms`));
    }, connectTimeoutMs);
    /** 连接失败处理 */
    const onError = (error: Error): void => {
      clearTimeout(timer);
      reject(error);
    };
    client.once('error', onError);
    client.once('connect', () => {
      clearTimeout(timer);
      client.off('error', onError);
      resolve(client);
    });
  });

  /** 未完成响应缓冲 */
  // 统一缓冲类型，避免分块拼接推断出 ArrayBuffer 差异
  let buffer: Buffer = Buffer.alloc(0);
  /** 连接是否关闭 */
  let closed = false;
  /** 下一个请求标识 */
  let nextId = 1;
  /** 在途请求表 */
  const pending = new Map<PredictDaemonRequestId, PendingPredictRequest>();

  /**
   * 拒绝全部在途请求并标记关闭。
   * @param reason 失败原因
   */
  const rejectAll = (reason: string): void => {
    if (closed) {
      return;
    }
    closed = true;
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
    pending.clear();
  };

  /**
   * 解析并结算一行响应。
   * @param line 响应行
   */
  const onLine = (line: string): void => {
    /** 响应对象 */
    const response = parsePredictDaemonResponse(line);
    if (!response) {
      return;
    }
    // 无 id 的失败响应无法关联在途请求
    if (response.id === null) {
      return;
    }
    /** 对应在途请求 */
    const entry = pending.get(response.id);
    if (!entry) {
      return;
    }
    pending.delete(response.id);
    clearTimeout(entry.timer);
    entry.resolve(response);
  };

  socket.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    /** 完整行与剩余缓冲 */
    const { lines, rest } = extractPredictLines(buffer);
    buffer = rest;
    for (const lineBytes of lines) {
      onLine(lineBytes.toString('utf8').replace(/\r$/, ''));
    }
    if (buffer.length > maxLineBytes) {
      rejectAll(`predict daemon response line exceeded ${maxLineBytes} bytes`);
      socket.destroy();
    }
  });
  socket.on('close', () => rejectAll('predict daemon connection closed'));
  socket.on('error', (error: Error) => rejectAll(`predict daemon connection error: ${error.message}`));

  return {
    endpoint: options.endpoint,
    request: (payload: PredictDaemonPayload) => {
      if (closed) {
        return Promise.reject(new Error('predict daemon connection closed'));
      }
      /** 请求标识 */
      const id = nextId;
      nextId += 1;
      /** 完整请求 */
      const message: PredictDaemonRequest = { ...payload, id };
      return new Promise<PredictDaemonResponse>((resolve, reject) => {
        /** 请求超时定时器 */
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`predict daemon ${payload.op} timed out after ${requestTimeoutMs}ms`));
        }, requestTimeoutMs);
        pending.set(id, { resolve, reject, timer });
        socket.write(`${JSON.stringify(message)}\n`, 'utf8');
      });
    },
    close: () => {
      rejectAll('predict daemon client closed');
      socket.destroy();
    },
    isClosed: () => closed,
  };
}
