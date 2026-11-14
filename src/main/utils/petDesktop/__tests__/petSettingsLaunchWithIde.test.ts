/**
 * 桌宠设置存储：联动启动字段默认值/合并/归一化。
 *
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
  }),
);

/** 每用例重新加载模块，获得全新单例与内存存储 */
const loadStore = async () => {
  let mod = {} as typeof import('../petSettingsStore');
  await jest.isolateModulesAsync(async () => {
    mod = (await import('../petSettingsStore')) as typeof import('../petSettingsStore');
  });
  return mod.getPetSettingsStore();
};

export {};

describe('petSettingsStore 联动启动字段', () => {
  test('默认值为关闭', async () => {
    const settings = (await loadStore()).getSettings();
    expect(settings.launchWithIde).toBe(false);
  });

  test('update 合并 launchWithIde 为开启', async () => {
    const store = await loadStore();
    store.updateSettings({ launchWithIde: true });
    expect(store.getSettings().launchWithIde).toBe(true);
  });

  test('归一化非法值 yes 为关闭', async () => {
    const store = await loadStore();
    // info 绕过类型约束写入非法值，验证读取归一化
    store.updateSettings({ launchWithIde: 'yes' as unknown as boolean });
    expect(store.getSettings().launchWithIde).toBe(false);
  });

  test('归一化非法值 1 为关闭', async () => {
    const store = await loadStore();
    // info 绕过类型约束写入非法值，验证读取归一化
    store.updateSettings({ launchWithIde: '1' as unknown as boolean });
    expect(store.getSettings().launchWithIde).toBe(false);
  });
});

describe('petSettingsStore 下载通知字段', () => {
  test('默认关闭', async () => {
    const settings = (await loadStore()).getSettings();
    expect(settings.downloadNotice).toBe(false);
  });

  test('update 合并下载通知为开启', async () => {
    const store = await loadStore();
    store.updateSettings({ downloadNotice: true });
    expect(store.getSettings().downloadNotice).toBe(true);
  });

  test('归一化非法值为关闭', async () => {
    const store = await loadStore();
    store.updateSettings({ downloadNotice: 'yes' as unknown as boolean });
    expect(store.getSettings().downloadNotice).toBe(false);
  });
});
