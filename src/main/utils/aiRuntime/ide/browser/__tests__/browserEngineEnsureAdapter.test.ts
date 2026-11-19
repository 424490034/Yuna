/**
 * @jest-environment node
 */
// info 开窗入口引擎门禁适配测试：显式回退可见、不可用诚实失败、非 Chromium 不静默替代

// info 隔离真实浏览器探测依赖：本用例全部通过注入探测器驱动
jest.mock('../browserRelayBrowser', () => ({
  detectDefaultBrowser: jest.fn(),
}));
jest.mock('../browserRelayCore', () => ({
  isBrowserRelayExtensionInstalled: jest.fn(),
}));

import { openBrowserEnsureEngineGate } from '../browserEngineEnsureAdapter';
import type {
  BrowserEngineKind,
  BrowserEngineProbeInputs,
} from '../browserEngineCapabilityCore';

/** 按可用集合构造注入探测器 */
function probesOf(
  available: readonly BrowserEngineKind[],
): BrowserEngineProbeInputs {
  /** 单个引擎的确定性探测结果 */
  const outcomeOf = (engine: BrowserEngineKind) =>
    available.includes(engine)
      ? { available: true }
      : { available: false, reason: `${engine}-missing` };
  return {
    probes: {
      chromium: () => outcomeOf('chromium'),
      edge: () => outcomeOf('edge'),
      webkit: () => outcomeOf('webkit'),
      relay: () => outcomeOf('relay'),
    },
  };
}

describe('openBrowserEnsureEngineGate', () => {
  it('请求引擎可用时放行并写入引擎信息', async () => {
    const gate = await openBrowserEnsureEngineGate({
      engine: 'chromium',
      probeInputs: probesOf(['chromium']),
    });

    expect(gate.failure).toBeUndefined();
    expect(gate.decorate({ ok: true })).toMatchObject({
      ok: true,
      engine: 'chromium',
    });
    expect(gate.decorate({ ok: true }).engineExplanation).toContain('chromium');
  });

  it('请求引擎不可用且未开启回退时返回显式失败', async () => {
    const gate = await openBrowserEnsureEngineGate({
      engine: 'webkit',
      probeInputs: probesOf(['chromium']),
    });

    expect(gate.failure).toMatchObject({
      ok: false,
      opened: false,
      hasWebview: false,
    });
    expect(gate.failure?.error).toContain('browser-engine-unavailable');
    expect(gate.failure?.engineExplanation).toContain('webkit');
  });

  it('开启回退时显式装饰为回退引擎并说明切换', async () => {
    const gate = await openBrowserEnsureEngineGate({
      engine: 'webkit',
      allowFallback: true,
      probeInputs: probesOf(['chromium']),
    });

    expect(gate.failure).toBeUndefined();
    const decorated = gate.decorate({ ok: true });
    expect(decorated).toMatchObject({ ok: true, engine: 'chromium' });
    expect(decorated.engineExplanation).toContain('fallback');
  });

  it('选中的非 Chromium 引擎在开窗入口诚实失败', async () => {
    const gate = await openBrowserEnsureEngineGate({
      engine: 'edge',
      probeInputs: probesOf(['edge']),
    });

    expect(gate.failure?.error).toContain(
      'browser-engine-not-supported-by-ensure',
    );
    expect(gate.failure?.engine).toBe('edge');
  });

  it('Edge 探测失败时按失败原因拒绝且回退不选中 Edge', async () => {
    const probeInputs: BrowserEngineProbeInputs = {
      probes: {
        chromium: () => ({ available: true }),
        edge: () => {
          throw new Error('edge detection failed');
        },
        webkit: () => ({ available: false, reason: 'webkit-missing' }),
        relay: () => ({ available: false, reason: 'relay-missing' }),
      },
    };

    const blocked = await openBrowserEnsureEngineGate({
      engine: 'edge',
      probeInputs,
    });
    expect(blocked.failure?.error).toContain('browser-engine-unavailable');
    expect(blocked.failure?.engineExplanation).toContain('probe-failed');

    const fallback = await openBrowserEnsureEngineGate({
      engine: 'edge',
      allowFallback: true,
      probeInputs,
    });
    expect(fallback.failure).toBeUndefined();
    expect(fallback.decorate({ ok: true }).engine).toBe('chromium');
  });
});
