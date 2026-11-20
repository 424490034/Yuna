/**
 * @jest-environment node
 */
// info Tern 工具桥适配器测试：环境解析、可选暴露、真实会话接入与默认不回退

import { createDefaultBrowserEngineProbes } from '../browserEngineEnsureAdapter';
import { resolveTernToolBridge } from '../browserTernToolAdapter';
import { startTernOperationsServer } from './helpers/ternOperationsServer';

describe('resolveTernToolBridge 可选适配', () => {
  it('不在 Tern 面板时不暴露工具桥', async () => {
    /** 解析结果 */
    const resolved = await resolveTernToolBridge({ env: {} });
    expect(resolved.capability).toMatchObject({
      available: false,
      reason: 'not-in-tern-pane',
    });
    expect(resolved.bridge).toBeUndefined();
    expect(Object.keys(createDefaultBrowserEngineProbes().probes)).not.toContain('tern');
  });

  it('显式停用时仍保持不可用且不回退', async () => {
    /** 解析结果 */
    const resolved = await resolveTernToolBridge({
      env: { TERN_PANE: '5', TERN_PANE_SOCKET: '\\\\.\\pipe\\unused', YUNA_BROWSER_TERN: 'off' },
    });
    expect(resolved.capability).toMatchObject({ available: false, reason: 'disabled' });
    expect(resolved.bridge).toBeUndefined();
  });

  it('缺少套接字时保持不可用且不回退', async () => {
    /** 解析结果 */
    const resolved = await resolveTernToolBridge({ env: { TERN_PANE: '5' } });
    expect(resolved.capability).toMatchObject({
      available: false,
      reason: 'socket-not-configured',
    });
    expect(resolved.bridge).toBeUndefined();
  });

  it('探测可用时暴露工具桥并驱动真实会话', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({
      targets: [{ target: '3', title: 'Pane', url: 'https://example.com/pane' }],
      pane: 8,
    });
    try {
      /** 解析结果 */
      const resolved = await resolveTernToolBridge({
        env: { TERN_PANE: '8', TERN_PANE_SOCKET: server.socketPath },
      });
      expect(resolved.capability).toMatchObject({ available: true, pane: 8, socketPath: server.socketPath });
      expect(resolved.bridge).toBeDefined();
      if (!resolved.bridge) throw new Error('missing tern tool bridge');

      /** 目标列表结果 */
      const tabs = await resolved.bridge.run({ action: 'tabs' });
      expect(tabs).toMatchObject({
        ok: true,
        action: 'tabs',
        targets: [{ target: '3', title: 'Pane' }],
      });

      /** 状态结果 */
      const status = await resolved.bridge.run({ action: 'status' });
      expect(status).toMatchObject({ ok: true, action: 'status', status: { ready: true, pane: 8 } });

      resolved.bridge.close();
    } finally {
      await server.close();
    }
  });
});
