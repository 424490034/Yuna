/**
 * @jest-environment node
 */
// info Tern 线路失败测试：超时、断连、畸形帧与超大帧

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

describe('TernWireClient 失败处理', () => {
  it('请求超时后按 timeout 拒绝', async () => {
    /** 真实测试服务：永不响应 */
    const server = await startTernTestServer(() => undefined);
    /** 被测客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    try {
      await expect(client.request({ op: 'slow' }, { timeoutMs: 30 })).rejects.toMatchObject({
        kind: 'timeout',
      });
    } finally {
      client.close();
      await server.close();
    }
  });

  it('服务端断开连接时拒绝挂起请求', async () => {
    /** 请求已被服务端收到的信号 */
    const received = deferred<void>();
    /** 真实测试服务：收到请求后立即销毁连接 */
    const server = await startTernTestServer((_line, socket) => {
      received.resolve();
      socket.destroy();
    });
    /** 被测客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    try {
      /** 因断连失败的请求 */
      const pending = client.request({ op: 'drop' });
      await received.promise;
      await expect(pending).rejects.toMatchObject({ kind: 'closed' });
    } finally {
      client.close();
      await server.close();
    }
  });

  it('收到畸形行时按 protocol 拒绝并断开', async () => {
    /** 真实测试服务：返回非 JSON 行 */
    const server = await startTernTestServer((_line, socket) => {
      socket.write('not-a-json-frame\n');
    });
    /** 被测客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    try {
      await expect(client.request({ op: 'malformed' })).rejects.toMatchObject({
        kind: 'protocol',
      });
      expect(client.connected).toBe(false);
    } finally {
      client.close();
      await server.close();
    }
  });

  it('响应帧超过上限时按 protocol 拒绝', async () => {
    /** 真实测试服务：返回超过上限的结果行 */
    const server = await startTernTestServer((line, socket) => {
      /** 客户端发来的请求帧 */
      const frame = JSON.parse(line) as { id: number };
      /** 超长结果内容 */
      const result = 'x'.repeat(200);
      socket.write(`${JSON.stringify({ id: frame.id, result })}\n`);
    });
    /** 被测客户端：把帧上限压到 64 字节 */
    const client = new TernWireClient({
      socketPath: server.socketPath,
      maxFrameBytes: 64,
    });
    try {
      await expect(client.request({ op: 'big' })).rejects.toMatchObject({
        kind: 'protocol',
      });
    } finally {
      client.close();
      await server.close();
    }
  });
});
