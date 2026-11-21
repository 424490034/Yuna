/**
 * @jest-environment node
 */
// info Tern 线路接线测试：仅在显式调用且探测可用时返回客户端

import { resolveTernWireClient } from '../browserEngineEnsureAdapter';
import { startTernTestServer } from './helpers/ternWireServer';

describe('resolveTernWireClient 显式接线', () => {
  it('不在 Tern 面板时不创建客户端', async () => {
    /** 显式解析结果 */
    const resolution = await resolveTernWireClient({ env: {} });
    expect(resolution.capability).toMatchObject({
      available: false,
      reason: 'not-in-tern-pane',
    });
    expect(resolution.client).toBeUndefined();
  });

  it('探测到真实套接字时返回未连接的客户端', async () => {
    /** 真实测试服务 */
    const server = await startTernTestServer(() => undefined);
    try {
      /** 显式解析结果 */
      const resolution = await resolveTernWireClient({
        env: {
          TERN_PANE: '5',
          TERN_PANE_SOCKET: server.socketPath,
        },
      });
      expect(resolution.capability).toMatchObject({
        available: true,
        pane: 5,
        socketPath: server.socketPath,
      });
      expect(resolution.client).toBeDefined();
      resolution.client?.close();
    } finally {
      await server.close();
    }
  });
});
