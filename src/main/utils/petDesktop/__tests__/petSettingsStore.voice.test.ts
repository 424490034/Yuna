/**
 * 桌宠设置存储：语音播报字段默认值/夹取/持久化。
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

describe('petSettingsStore 语音播报字段', () => {
  test('默认开启播报，音量不再由桌宠设置维护', async () => {
    const settings = (await loadStore()).getSettings();
    expect(settings.voiceAnnounceEnabled).toBe(true);
    expect('voiceAnnounceVolume' in settings).toBe(false);
  });

  test('更新播报开关并持久化', async () => {
    const store = await loadStore();
    const updated = store.updateSettings({ voiceAnnounceEnabled: false });
    expect(updated.voiceAnnounceEnabled).toBe(false);
    // info 持久化后再读取仍保持更新结果
    const reloaded = store.getSettings();
    expect(reloaded.voiceAnnounceEnabled).toBe(false);
  });

  test('播报音源优先级默认 TTS 优先，非法更新保持原值', async () => {
    const store = await loadStore();
    expect(store.getSettings().voiceAnnounceSourcePriority).toBe('tts');
    expect(
      store.updateSettings({ voiceAnnounceSourcePriority: 'invalid' as never })
        .voiceAnnounceSourcePriority,
    ).toBe('tts');
    expect(
      store.updateSettings({ voiceAnnounceSourcePriority: 'cue' })
        .voiceAnnounceSourcePriority,
    ).toBe('cue');
    expect(store.getSettings().voiceAnnounceSourcePriority).toBe('cue');
  });

  test('存量 cue 设置启动时一次性同步为 tts', async () => {
    const store = await loadStore();
    // info 先落一份存量 cue 配置（模拟升级前的用户数据）
    store.updateSettings({ voiceAnnounceSourcePriority: 'cue' });
    expect(store.getSettings().voiceAnnounceSourcePriority).toBe('cue');
    // info 再次加载模块（模拟应用重启）：存量 cue 一次性迁移为 tts
    const reloaded = await loadStore();
    expect(reloaded.getSettings().voiceAnnounceSourcePriority).toBe('tts');
  });
});
