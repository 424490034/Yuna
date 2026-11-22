import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import path from 'node:path';

/** fnOS 平台 API 调用 */
export interface FnosApi {
  /** 调用平台方法并返回 data 字段 */
  call(method: string, data: Record<string, unknown>): Promise<unknown>;
}

/** fnOS API 选项 */
export interface CreateFnosApiOptions {
  /** Unix 套接字路径 */
  socketPath: string;
  /** 读取当前请求令牌 */
  token: () => string;
  /** 请求超时（毫秒） */
  timeoutMs?: number;
}

/** 默认超时 */
const DEFAULT_TIMEOUT_MS = 5000;

/** 响应大小上限 */
const MAX_RESPONSE_BYTES = 1024 * 1024;

/**
 * 判断值是否为普通对象
 * @param value 原始值
 * @returns 是否对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 创建 fnOS 平台 API 客户端
 * @param options 选项
 * @returns API 客户端
 */
export const createFnosApi = (options: CreateFnosApiOptions): FnosApi => {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!path.isAbsolute(options.socketPath) || options.socketPath.includes('\0')) {
    throw new Error('fnOS API 套接字必须为绝对路径');
  }
  return {
    call(method: string, data: Record<string, unknown>): Promise<unknown> {
      const token = options.token().trim();
      if (!token) {
        return Promise.reject(new Error('fnOS API 令牌不可用'));
      }
      const body = JSON.stringify({
        reqId: randomUUID(),
        req: method,
        appName: 'yuna',
        data,
      });
      return new Promise((resolve, reject) => {
        let settled = false;
        /** 结束请求 */
        const finish = (error?: unknown, value?: unknown): void => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timer);
          req.destroy();
          if (error) {
            reject(error instanceof Error ? error : new Error('fnOS API 请求失败'));
            return;
          }
          resolve(value);
        };
        const req = request(
          {
            socketPath: options.socketPath,
            path: '/api/v1/trimapp',
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${token}`,
              'content-length': Buffer.byteLength(body),
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            let size = 0;
            res.on('data', (chunk: Buffer) => {
              size += chunk.length;
              if (size > MAX_RESPONSE_BYTES) {
                finish(new Error('fnOS API 响应过大'));
                return;
              }
              chunks.push(chunk);
            });
            res.on('error', (error) => finish(error));
            res.on('end', () => {
              try {
                if (res.statusCode !== 200) {
                  throw new Error('fnOS API 不可用');
                }
                const parsed: unknown = JSON.parse(
                  Buffer.concat(chunks).toString('utf8'),
                );
                if (!isRecord(parsed) || parsed.code !== 0) {
                  throw new Error('fnOS API 返回失败');
                }
                finish(undefined, parsed.data);
              } catch (error) {
                finish(error);
              }
            });
          },
        );
        const timer = setTimeout(
          () => finish(new Error('fnOS API 请求超时')),
          timeoutMs,
        );
        req.on('error', (error) => finish(error));
        req.end(body);
      });
    },
  };
};
