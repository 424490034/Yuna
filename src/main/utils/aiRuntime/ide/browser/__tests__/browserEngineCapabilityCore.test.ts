// info 浏览器引擎能力探测测试：显式探测、异常降级、缺省探测与结果稳定性

import {
  BROWSER_ENGINE_KINDS,
  probeBrowserEngineCapabilities,
  type BrowserEngineProbeInputs,
} from '../browserEngineCapabilityCore';

/** 构造覆盖全部引擎的探测器（按可用集合返回结果） */
function buildProbes(input: {
  available: readonly string[];
  versions?: Partial<Record<string, string>>;
}): BrowserEngineProbeInputs {
  const outcomeOf = (engine: string) => {
    const version = input.versions?.[engine];
    if (input.available.includes(engine)) {
      return version ? { available: true, version } : { available: true };
    }
    return { available: false, reason: `${engine}-not-installed` };
  };
  return {
    probes: {
      chromium: () => outcomeOf('chromium'),
      edge: () => outcomeOf('edge'),
      webkit: () => outcomeOf('webkit'),
      relay: () => outcomeOf('relay'),
    },
  };
}

describe('probeBrowserEngineCapabilities', () => {
  it('显式探测可用引擎并保留版本与路径信息', async () => {
    const snapshot = await probeBrowserEngineCapabilities({
      probes: {
        chromium: () => ({ available: true, version: '131.0.0.0' }),
        edge: () => ({ available: true, executablePath: 'C:/Edge/msedge.exe' }),
        webkit: () => ({ available: false, reason: 'webkit-not-installed' }),
        relay: () => ({ available: false, reason: 'relay-extension-not-installed' }),
      },
    });

    expect(snapshot.capabilities.map((item) => item.engine)).toEqual([
      ...BROWSER_ENGINE_KINDS,
    ]);
    expect(snapshot.byEngine.chromium).toMatchObject({
      available: true,
      version: '131.0.0.0',
    });
    expect(snapshot.byEngine.edge).toMatchObject({
      available: true,
      executablePath: 'C:/Edge/msedge.exe',
    });
    expect(snapshot.byEngine.webkit).toMatchObject({
      available: false,
      failure: 'probe-reported-unavailable',
      detail: 'webkit-not-installed',
    });
  });

  it('探测抛错时标记 probe-failed 且不中断其他引擎', async () => {
    const snapshot = await probeBrowserEngineCapabilities({
      probes: {
        chromium: () => ({ available: true }),
        edge: () => {
          throw new Error('edge registry read failed');
        },
      },
    });

    expect(snapshot.byEngine.edge).toMatchObject({
      available: false,
      failure: 'probe-failed',
    });
    expect(snapshot.byEngine.edge.detail).toContain('edge registry read failed');
    expect(snapshot.byEngine.chromium.available).toBe(true);
    expect(snapshot.byEngine.webkit).toMatchObject({
      available: false,
      failure: 'probe-not-configured',
    });
  });

  it('缺少探测器时报告 probe-not-configured 而非误判可用', async () => {
    const snapshot = await probeBrowserEngineCapabilities({ probes: {} });

    for (const engine of BROWSER_ENGINE_KINDS) {
      expect(snapshot.byEngine[engine]).toMatchObject({
        available: false,
        failure: 'probe-not-configured',
      });
    }
  });

  it('异步探测器同样参与判定', async () => {
    const snapshot = await probeBrowserEngineCapabilities({
      probes: {
        relay: async () => ({ available: true, version: '1.2.3' }),
      },
    });

    expect(snapshot.byEngine.relay).toMatchObject({
      available: true,
      version: '1.2.3',
    });
  });

  it('重复探测结果稳定且顺序固定', async () => {
    const inputs = buildProbes({
      available: ['chromium', 'relay'],
      versions: { chromium: '134.0.0.0' },
    });
    const first = await probeBrowserEngineCapabilities(inputs);
    const second = await probeBrowserEngineCapabilities(inputs);

    expect(second).toEqual(first);
    expect(first.capabilities.map((item) => item.engine)).toEqual([
      ...BROWSER_ENGINE_KINDS,
    ]);
  });
});
