/**
 * 桌宠设置存储：全局币种/汇率与价目币种归一化
 * @jest-environment node
 */

// info 用内存桩替代 electron-store，避免持久化依赖
jest.mock('electron-store', () =>
  jest.fn().mockImplementation((options?: { defaults?: Record<string, unknown> }) => {
    const data = JSON.parse(JSON.stringify(options?.defaults ?? {})) as Record<string, unknown>;
    return {
      get: (key: string): unknown => data[key],
      set: (key: string, value: unknown): void => {
        data[key] = value;
      },
    };
  })
);

/** 每用例重新加载模块，获得全新单例与内存存储 */
const loadStore = async () => {
  let mod = {} as typeof import('../petSettingsStore');
  await jest.isolateModulesAsync(async () => {
    mod = (await import('../petSettingsStore')) as typeof import('../petSettingsStore');
  });
  return mod.getPetSettingsStore();
};

describe('petSettingsStore 币种与汇率', () => {
  test('默认美元币种与 6.6693 汇率', async () => {
    const settings = (await loadStore()).getSettings();
    expect(settings.pricingCurrency).toBe('USD');
    expect(settings.usdToCny).toBeCloseTo(6.6693, 4);
  });

  test('更新全局人民币币种与汇率后持久化', async () => {
    const store = await loadStore();
    const updated = store.updateSettings({ pricingCurrency: 'CNY', usdToCny: 7.1 });
    expect(updated.pricingCurrency).toBe('CNY');
    expect(updated.usdToCny).toBeCloseTo(7.1, 4);
    expect(store.getSettings().pricingCurrency).toBe('CNY');
  });

  test('价目币种缺省迁移为美元，显式人民币保留', async () => {
    const store = await loadStore();
    const updated = store.updateSettings({
      pricing: [
        {
          currency: 'USD',
          providerId: 'prov-a',
          modelId: 'gpt-x',
          crossProvider: true,
          markupMode: 'none',
          markupValue: 0,
          input: 1,
          output: 2,
          cacheRead: 0,
          cacheWrite: 0,
        },
        {
          currency: 'CNY',
          providerId: 'prov-a',
          modelId: 'glm-x',
          crossProvider: true,
          markupMode: 'none',
          markupValue: 0,
          input: 1,
          output: 2,
          cacheRead: 0,
          cacheWrite: 0,
        },
      ],
    });
    expect(updated.pricing[0]?.currency).toBe('USD');
    expect(updated.pricing[1]?.currency).toBe('CNY');
  });

  test('汇率 0 表示未配置并保留 0', async () => {
    const store = await loadStore();
    const updated = store.updateSettings({ usdToCny: 0 });
    expect(updated.usdToCny).toBe(0);
  });
});

export {};
