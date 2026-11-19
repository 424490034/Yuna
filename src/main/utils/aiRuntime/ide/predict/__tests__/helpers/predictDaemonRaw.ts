/**
 * 预测 daemon 原始连接测试辅助：直接按行收发，绕过客户端类型层。
 */

import fs from 'node:fs';
import net from 'node:net';

import { isPredictNamedPipe, resolvePredictDaemonEndpoint } from '../../predictDaemonWire';

/** 原始收发选项 */
export interface RawPredictExchangeOptions {
  /** daemon 端点 */
  endpoint: string;
  /** 发送的原始文本 */
  raw: string;
  /** 超时毫秒数 */
  timeoutMs?: number;
}

/**
 * 连接端点、发送原始文本并读取首个响应行。
 * @param options 原始收发选项
 * @returns 响应行
 */
export function exchangeRawPredict(options: RawPredictExchangeOptions): Promise<string> {
  /** 超时毫秒数 */
  const timeoutMs = options.timeoutMs ?? 2_000;
  return new Promise<string>((resolve, reject) => {
    /** 原始连接 */
    const socket = net.createConnection(options.endpoint);
    /** 已接收字节 */
    const chunks: Buffer[] = [];
    /** 是否已结算 */
    let settled = false;
    /** 超时定时器 */
    const timer = setTimeout(() => {
      settle(new Error('raw predict exchange timed out'));
    }, timeoutMs);
    /** 清理并结算 */
    const settle = (error: Error | null, value?: string): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) {
        reject(error);
      } else {
        resolve(value ?? '');
      }
    };
    socket.on('connect', () => socket.write(options.raw, 'utf8'));
    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      /** 合并后的数据 */
      const merged = Buffer.concat(chunks);
      /** 换行位置 */
      const index = merged.indexOf(0x0a);
      if (index >= 0) {
        settle(null, merged.subarray(0, index).toString('utf8'));
      }
    });
    socket.on('error', (error: Error) => settle(error));
    socket.on('close', () => {
      if (!settled) {
        settle(new Error('raw predict connection closed before a response line'));
      }
    });
  });
}

/** 静默服务端模式 */
export type RawPredictServerMode = 'silent' | 'destroy-on-data';

/** 原始服务端句柄 */
export interface RawPredictServer {
  /** 监听端点 */
  endpoint: string;
  /** 关闭服务端 */
  close: () => Promise<void>;
}

/**
 * 启动不实现协议的服务端，用于客户端超时与断开测试。
 * @param mode 服务端行为
 * @returns 服务端句柄
 */
export async function startRawPredictServer(mode: RawPredictServerMode): Promise<RawPredictServer> {
  /** 监听端点 */
  const endpoint = resolvePredictDaemonEndpoint();
  /** 活动连接 */
  const sockets = new Set<net.Socket>();
  /** 服务端 */
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));
    if (mode === 'destroy-on-data') {
      socket.once('data', () => socket.destroy());
    }
  });
  if (!isPredictNamedPipe(endpoint)) {
    try {
      fs.rmSync(endpoint, { force: true });
    } catch {
      // info 陈旧端点清理失败时交由 listen 报错
    }
  }
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(endpoint, () => resolve());
  });
  return {
    endpoint,
    close: async () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      sockets.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (!isPredictNamedPipe(endpoint)) {
        try {
          fs.rmSync(endpoint, { force: true });
        } catch {
          // info 端点已不存在时忽略
        }
      }
    },
  };
}
