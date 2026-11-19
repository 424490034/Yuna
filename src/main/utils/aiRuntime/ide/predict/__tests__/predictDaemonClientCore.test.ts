/**
 * 本地预测 daemon 客户端测试：连接、关闭、请求超时、断开拒绝与连接失败。
 */

import { connectPredictDaemonClient } from '../predictDaemonClientCore';
import { resolvePredictDaemonEndpoint } from '../predictDaemonWire';
import { resolvePredictPolicy } from '../predictPolicyCore';
import { startPredictDaemon } from '../predictDaemonCore';
import { startRawPredictServer } from './helpers/predictDaemonRaw';

/** 构造启用策略 */
function enabledPolicy() {
  return resolvePredictPolicy({ enabled: true, timeoutMs: 2_000 });
}

describe('predictDaemonClientCore 连接与关闭', () => {
  it('连接真实 daemon 后可请求并在关闭后拒绝新请求', async () => {
    /** daemon 句柄 */
    const daemon = await startPredictDaemon({ policy: enabledPolicy(), endpoint: resolvePredictDaemonEndpoint() });
    /** 客户端 */
    const client = await connectPredictDaemonClient({ endpoint: daemon.endpoint });
    try {
      /** ping 响应 */
      const response = await client.request({ op: 'ping' });
      expect(response).toMatchObject({ ok: true, op: 'ping' });

      client.close();
      expect(client.isClosed()).toBe(true);
      await expect(client.request({ op: 'ping' })).rejects.toThrow(/connection closed/);
    } finally {
      client.close();
      await daemon.stop();
    }
  });

  it('close 拒绝在途请求', async () => {
    /** 静默服务端 */
    const server = await startRawPredictServer('silent');
    /** 客户端 */
    const client = await connectPredictDaemonClient({ endpoint: server.endpoint, requestTimeoutMs: 5_000 });
    try {
      /** 在途请求 */
      const pending = client.request({ op: 'ping' });
      client.close();

      await expect(pending).rejects.toThrow(/client closed/);
    } finally {
      client.close();
      await server.close();
    }
  });

  it('连接不存在的端点时拒绝', async () => {
    /** 未监听端点 */
    const missing = resolvePredictDaemonEndpoint();

    await expect(connectPredictDaemonClient({ endpoint: missing, connectTimeoutMs: 500 })).rejects.toThrow();
  });
});

describe('predictDaemonClientCore 超时与断开', () => {
  it('服务端不响应时按请求超时拒绝', async () => {
    /** 静默服务端 */
    const server = await startRawPredictServer('silent');
    /** 客户端 */
    const client = await connectPredictDaemonClient({ endpoint: server.endpoint, requestTimeoutMs: 60 });
    try {
      await expect(client.request({ op: 'ping' })).rejects.toThrow(/timed out/);
    } finally {
      client.close();
      await server.close();
    }
  });

  it('服务端断开连接时拒绝在途请求', async () => {
    /** 断开服务端 */
    const server = await startRawPredictServer('destroy-on-data');
    /** 客户端 */
    const client = await connectPredictDaemonClient({ endpoint: server.endpoint, requestTimeoutMs: 5_000 });
    try {
      await expect(client.request({ op: 'ping' })).rejects.toThrow(/closed/);
    } finally {
      client.close();
      await server.close();
    }
  });
});
