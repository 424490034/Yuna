/**
 * @jest-environment node
 */
// info Tern 线路基础测试：请求/响应、并发关联、关闭与重连

import { TernWireClient } from '../browserTernWireCore';
import { startTernTestServer } from './helpers/ternWireServer';

/** 可外部完成的 Promise 句柄 */
interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

/** 创建可外部完成的 Promise */
function deferred<T>(): Deferred<T> {
  /** 内部完成函数 */
  let resolve!: (value: T) => void;
  /** 内部拒绝函数 */
  let reject!: (reason: unknown) => void;
  /** 对外暴露的 Promise */
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('TernWireClient 基础通信', () => {
  it('发送请求并按 id 返回结果', async () => {
    /** 真实测试服务 */
    const server = await startTernTestServer((line, socket) => {
      /** 客户端发来的请求帧 */
      const frame = JSON.parse(line) as { id: number; op: string };
      socket.write(
        `${JSON.stringify({ id: frame.id, result: { op: frame.op, ok: true } })}\n`,
      );
    });
    /** 被测客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    try {
      /** 请求结果 */
      const result = await client.request({ op: 'ping' });
      expect(result).toEqual({ op: 'ping', ok: true });
      expect(server.connectionCount()).toBe(1);
    } finally {
      client.close();
      await server.close();
    }
  });

  it('并发请求按 id 乱序返回仍正确关联', async () => {
    /** 真实测试服务 */
    const server = await startTernTestServer((line, socket) => {
      /** 客户端发来的请求帧 */
      const frame = JSON.parse(line) as { id: number; value: number };
      /** 让先发的请求更晚返回，验证按 id 关联 */
      const delay = frame.value === 1 ? 30 : 5;
      setTimeout(() => {
        socket.write(
          `${JSON.stringify({ id: frame.id, result: frame.value * 2 })}\n`,
        );
      }, delay);
    });
    /** 被测客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    try {
      /** 两个并发请求的结果 */
      const [first, second] = await Promise.all([
        client.request({ value: 1 }),
        client.request({ value: 2 }),
      ]);
      expect(first).toBe(2);
      expect(second).toBe(4);
    } finally {
      client.close();
      await server.close();
    }
  });

  it('关闭后拒绝挂起请求并可重新连接', async () => {
    /** 挂起请求已被服务端收到的信号 */
    const received = deferred<void>();
    /** 真实测试服务：hang 请求不响应，其余请求正常响应 */
    const server = await startTernTestServer((line, socket) => {
      /** 客户端发来的请求帧 */
      const frame = JSON.parse(line) as { id: number; op: string };
      if (frame.op === 'hang') {
        received.resolve();
        return;
      }
      socket.write(`${JSON.stringify({ id: frame.id, result: 'pong' })}\n`);
    });
    /** 被测客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    try {
      /** 一直挂起的请求 */
      const pending = client.request({ op: 'hang' });
      await received.promise;
      client.close();
      await expect(pending).rejects.toMatchObject({ kind: 'closed' });
      /** 重连后的请求结果 */
      const result = await client.request({ op: 'ping' });
      expect(result).toBe('pong');
      expect(server.connectionCount()).toBe(2);
    } finally {
      client.close();
      await server.close();
    }
  });
});
