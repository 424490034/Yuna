/**
 * @jest-environment node
 */
// info Tern 可选 API 接线测试：仅在显式解析且探测可用时暴露操作与会话

import {
  createDefaultBrowserEngineProbes,
  resolveTernBrowserApi,
} from '../browserEngineEnsureAdapter';
import { startTernOperationsServer } from './helpers/ternOperationsServer';

describe('resolveTernBrowserApi 可选接线', () => {
  it('不在 Tern 面板时不暴露操作与会话', async () => {
    /** 可选解析结果 */
    const api = await resolveTernBrowserApi({ env: {} });
    expect(api.capability).toMatchObject({
      available: false,
      reason: 'not-in-tern-pane',
    });
    expect(api.operations).toBeUndefined();
    expect(api.session).toBeUndefined();
  });

  it('探测可用时暴露操作与会话且不进入默认探测集合', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: [] });
    try {
      /** 可选解析结果 */
      const api = await resolveTernBrowserApi({
        env: { TERN_PANE: '5', TERN_PANE_SOCKET: server.socketPath },
      });
      expect(api.capability).toMatchObject({ available: true, pane: 5 });
      expect(api.operations).toBeDefined();
      expect(api.session).toBeDefined();
      expect(api.session?.snapshot.state).toBe('idle');

      /** 默认探测集合 */
      const defaults = createDefaultBrowserEngineProbes();
      expect(Object.keys(defaults.probes)).not.toContain('tern');

      api.session?.close();
    } finally {
      await server.close();
    }
  });
});
