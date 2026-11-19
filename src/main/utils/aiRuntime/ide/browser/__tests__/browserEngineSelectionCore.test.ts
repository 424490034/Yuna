// info 浏览器引擎选择与回退测试：显式选择、显式回退、禁止静默切换与确定性

import {
  probeBrowserEngineCapabilities,
  type BrowserEngineCapabilitySnapshot,
  type BrowserEngineKind,
} from '../browserEngineCapabilityCore';
import {
  DEFAULT_BROWSER_ENGINE_FALLBACK_ORDER,
  selectBrowserEngine,
} from '../browserEngineSelectionCore';

/** 按可用引擎集合构造成熟的能力快照 */
async function snapshotOf(
  available: readonly BrowserEngineKind[],
): Promise<BrowserEngineCapabilitySnapshot> {
  return probeBrowserEngineCapabilities({
    probes: {
      chromium: () =>
        available.includes('chromium')
          ? { available: true }
          : { available: false, reason: 'chromium-missing' },
      edge: () =>
        available.includes('edge')
          ? { available: true }
          : { available: false, reason: 'edge-missing' },
      webkit: () =>
        available.includes('webkit')
          ? { available: true }
          : { available: false, reason: 'webkit-missing' },
      relay: () =>
        available.includes('relay')
          ? { available: true }
          : { available: false, reason: 'relay-missing' },
    },
  });
}

describe('selectBrowserEngine', () => {
  it('请求引擎可用时直接选中且不产生回退链', async () => {
    const capabilities = await snapshotOf(['edge']);
    const selection = selectBrowserEngine({ requested: 'edge', capabilities });

    expect(selection).toMatchObject({
      requested: 'edge',
      selected: 'edge',
      switched: false,
      allowFallback: false,
      reason: 'requested-available',
      fallbackChain: [],
    });
    expect(selection.explanation).toContain('edge');
  });

  it('请求引擎缺失且未开启回退时不切换并给出原因', async () => {
    const capabilities = await snapshotOf(['chromium']);
    const selection = selectBrowserEngine({ requested: 'webkit', capabilities });

    expect(selection).toMatchObject({
      requested: 'webkit',
      selected: null,
      switched: false,
      allowFallback: false,
      reason: 'requested-unavailable',
      fallbackChain: [],
    });
    expect(selection.explanation).toContain('webkit');
    expect(selection.explanation).toContain('unavailable');
  });

  it('开启回退时显式选中回退引擎并完整说明切换', async () => {
    const capabilities = await snapshotOf(['chromium', 'relay']);
    const selection = selectBrowserEngine({
      requested: 'webkit',
      capabilities,
      allowFallback: true,
    });

    expect(selection).toMatchObject({
      requested: 'webkit',
      selected: 'chromium',
      switched: true,
      allowFallback: true,
      reason: 'fallback-selected',
    });
    expect(selection.fallbackChain.map((item) => item.engine)).toEqual(
      DEFAULT_BROWSER_ENGINE_FALLBACK_ORDER.filter((engine) => engine !== 'webkit'),
    );
    expect(selection.explanation).toContain('webkit');
    expect(selection.explanation).toContain('chromium');
    expect(selection.explanation).toContain('fallback');
  });

  it('未开启回退时即使存在其他可用引擎也绝不静默切换', async () => {
    const capabilities = await snapshotOf(['chromium', 'edge', 'relay']);
    const selection = selectBrowserEngine({
      requested: 'webkit',
      capabilities,
      allowFallback: false,
    });

    expect(selection.selected).toBeNull();
    expect(selection.switched).toBe(false);
    expect(selection.reason).toBe('requested-unavailable');
  });

  it('Edge 探测失败时按失败原因拒绝，且回退不会选中 Edge', async () => {
    const capabilities = await probeBrowserEngineCapabilities({
      probes: {
        chromium: () => ({ available: true }),
        edge: () => {
          throw new Error('edge detection failed');
        },
        webkit: () => ({ available: false, reason: 'webkit-missing' }),
        relay: () => ({ available: false, reason: 'relay-missing' }),
      },
    });

    const blocked = selectBrowserEngine({ requested: 'edge', capabilities });
    expect(blocked.selected).toBeNull();
    expect(blocked.switched).toBe(false);
    expect(blocked.explanation).toContain('probe-failed');

    const fallback = selectBrowserEngine({
      requested: 'edge',
      capabilities,
      allowFallback: true,
    });
    expect(fallback.selected).toBe('chromium');
    expect(fallback.switched).toBe(true);
    expect(fallback.explanation).toContain('edge');
    expect(fallback.explanation).toContain('chromium');
  });

  it('所有引擎都不可用时明确返回无可用引擎', async () => {
    const capabilities = await snapshotOf([]);
    const selection = selectBrowserEngine({
      requested: 'chromium',
      capabilities,
      allowFallback: true,
    });

    expect(selection).toMatchObject({
      selected: null,
      switched: false,
      reason: 'no-engine-available',
    });
    expect(selection.fallbackChain.every((item) => !item.available)).toBe(true);
    expect(selection.explanation).toContain('no');
  });

  it('自定义回退顺序生效且重复调用结果一致', async () => {
    const capabilities = await snapshotOf(['chromium', 'relay']);
    const input = {
      requested: 'webkit' as const,
      capabilities,
      allowFallback: true,
      fallbackOrder: ['relay', 'chromium', 'edge', 'webkit'] as const,
    };
    const first = selectBrowserEngine(input);
    const second = selectBrowserEngine(input);

    expect(first.selected).toBe('relay');
    expect(first.fallbackChain.map((item) => item.engine)).toEqual([
      'relay',
      'chromium',
      'edge',
    ]);
    expect(second).toEqual(first);
  });
});
