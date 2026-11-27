/**
 * 桌宠设置存储：多实例 pets/physics/AI 双模型字段默认注入/迁移标记/夹取。
 *
 * @jest-environment node
 */

import {
  DEFAULT_PET_AI,
  DEFAULT_PET_INSTANCE,
  DEFAULT_PET_PHYSICS,
} from '../petSettingsSchema';

// info 可控预置数据（模拟存量旧版本持久化内容，仅本文件 jest.mock 工厂读取）
const mockPreSeed: { value?: Record<string, unknown> } = {};

// info 用内存桩替代 electron-store，避免持久化依赖（支持用例预置存量数据）
jest.mock('electron-store', () =>
  jest.fn().mockImplementation((options?: { defaults?: Record<string, unknown> }) => {
    /** 合并构造默认值与用例预置数据（预置优先，模拟旧版本存储） */
    const data = {
      ...JSON.parse(JSON.stringify(options?.defaults ?? {})),
      ...JSON.parse(JSON.stringify(mockPreSeed.value ?? {})),
    } as Record<string, unknown>;
    return {
      get: (key: string): unknown => data[key],
      set: (key: string, value: unknown): void => {
        data[key] = value;
      },
    };
  }),
);

/** 每用例重新加载模块，获得全新单例与内存存储（命名区别于同目录其他测试的 loadStore） */
const loadPetsStore = async () => {
  let mod = {} as typeof import('../petSettingsStore');
  await jest.isolateModulesAsync(async () => {
    mod = (await import('../petSettingsStore')) as typeof import('../petSettingsStore');
  });
  return mod.getPetSettingsStore();
};

describe('petSettingsStore 多实例与物理/AI 配置', () => {
  // info 每用例清空预置数据，避免串扰
  afterEach(() => {
    mockPreSeed.value = undefined;
  });

  test('无 pets[] 时注入首只默认实例并打迁移标记', async () => {
    // info 预置旧版本存量设置（仅 size:300，无 pets 字段）
    mockPreSeed.value = { settings: { size: 300 } };
    const snap = (await loadPetsStore()).buildSnapshot();
    expect(snap.pets).toHaveLength(1);
    expect(snap.pets[0]).toMatchObject({
      id: 'main',
      name: '宠物',
      packRoot: 'main',
      size: 260,
      fixedEnabled: true,
    });
    expect(snap.migrations.petsArrayV1).toBe(true);
  });

  test('全新存储默认即含首只默认实例', async () => {
    const snap = (await loadPetsStore()).buildSnapshot();
    expect(snap.pets).toHaveLength(1);
    expect(snap.pets[0].display).toBe('both');
    expect(snap.pets[0].position).toMatchObject({ corner: 'top-right', marginX: 24, marginY: 100 });
  });

  test('physics 字段夹取：restitution 限 0-1、gravity 限 0-5000', async () => {
    const store = await loadPetsStore();
    const updated = store.updateSettings({
      physics: { ...DEFAULT_PET_PHYSICS, restitution: 5, gravity: -10 },
    });
    expect(updated.physics.restitution).toBe(1);
    expect(updated.physics.gravity).toBe(0);
    // info 未提交字段保持当前值（不因部分更新回默认）
    expect(updated.physics.throwPower).toBe(1);
    expect(store.getSettings().physics.gravity).toBe(0);
  });

  test('chatMemoryRounds 夹取 0-200；eventsRefreshSec.whisper 默认 300', async () => {
    const store = await loadPetsStore();
    const updated = store.updateSettings({
      ai: { ...DEFAULT_PET_AI, chatMemoryRounds: 500 },
    });
    expect(updated.ai.chatMemoryRounds).toBe(200);
    // info 其余 AI 字段保持当前值
    expect(updated.ai.chatAnimationEnabled).toBe(true);
    expect(updated.ai.chatImageLimit).toBe(20);
    expect(store.getSettings().eventsRefreshSec.whisper).toBe(300);
    expect(store.getSettings().eventsRefreshSec.balance).toBe(1800);
    expect(store.getSettings().eventsRefreshSec.sleepTalk).toBe(60);
  });

  test('pets 数组整体更新并持久化（逐实例归一）', async () => {
    const store = await loadPetsStore();
    const updated = store.updateSettings({
      pets: [
        { ...DEFAULT_PET_INSTANCE, id: 'b', name: '二号', packRoot: 'b', size: 999, display: 'desktop' },
      ],
    });
    expect(updated.pets).toHaveLength(1);
    expect(updated.pets[0]).toMatchObject({
      id: 'b',
      size: 400,
      display: 'desktop',
      balanceEnabled: true,
    });
    expect(store.getSettings().pets[0].id).toBe('b');
  });

  test('实例 sleepPhrases 归一化：合法词条保留、非法条目剔除、空池整体剔除', async () => {
    const store = await loadPetsStore();
    const updated = store.updateSettings({
      pets: [
        {
          ...DEFAULT_PET_INSTANCE,
          id: 'c',
          sleepPhrases: {
            sleepTalk: ['包内梦话', 123 as unknown as string, '  '],
            disturbed: ['包内拒绝'],
            angryWake: [],
          },
        },
      ],
    });
    // info 合法词条保留，非字符串/空白词条剔除，空池剔除字段
    expect(updated.pets[0].sleepPhrases).toEqual({
      sleepTalk: ['包内梦话'],
      disturbed: ['包内拒绝'],
    });
    // info 三池均无效时整体剔除字段
    const cleaned = store.updateSettings({
      pets: [{ ...DEFAULT_PET_INSTANCE, id: 'd', sleepPhrases: { sleepTalk: [] } }],
    });
    expect(cleaned.pets[0].sleepPhrases).toBeUndefined();
  });

  test('font/通知/城市默认值与夹取', async () => {
    const store = await loadPetsStore();
    const settings = store.getSettings();
    expect(settings.font).toBe(13);
    expect(settings.notificationsEnabled).toBe(true);
    expect(settings.notifyWhenFocused).toBe(false);
    expect(settings.environmentCity).toBe('');
    const updated = store.updateSettings({
      font: 999,
      notifyWhenFocused: true,
      environmentCity: '北京',
    });
    expect(updated.font).toBe(64);
    expect(updated.notifyWhenFocused).toBe(true);
    expect(updated.environmentCity).toBe('北京');
  });
});
