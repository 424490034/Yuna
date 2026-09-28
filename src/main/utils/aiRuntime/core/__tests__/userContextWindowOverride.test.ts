/**
 * @jest-environment node
 */
// info userContextWindowOverride 单元测试
// info 覆盖：用户配置窗口读取（键匹配/非法值防御/异常防御）与能力段构造

// info mock IDE 设置 store（避免 electron-store 依赖链加载）
const mockStore = {
  get: jest.fn(),
};

jest.mock('../../ide/chat/ideYunaSettingsStore', () => ({
  getIdeYunaSettingsStore: jest.fn(() => mockStore),
}));

// info mock 存储键常量
jest.mock('../../../../consts', () => ({
  StoreStorageKey: { IdeYunaSettingsStore: 'ide-yuna-settings-test-key' },
}));

import { overrideContextWindowCaps, resolveUserContextWindowOverride } from '../userContextWindowOverride';

// info 构造快照辅助
const snapshotWith = (entries: unknown) => ({
  models: { entries },
});

beforeEach(() => {
  jest.clearAllMocks();
});

// info 键匹配语义
describe('resolveUserContextWindowOverride 键匹配', () => {
  // info 测试用例: 条目 id 精确等于 modelRef 时命中
  it('条目 id 精确等于 modelRef 时命中', () => {
    mockStore.get.mockReturnValue(
      snapshotWith([{ id: 'openai-compatible/my-model', contextWindowTokens: 131_072 }]),
    );

    expect(resolveUserContextWindowOverride('openai-compatible/my-model', 'my-model')).toBe(131_072);
  });

  // info 测试用例: 条目 id 等于纯模型名时命中
  it('条目 id 等于纯模型名时命中', () => {
    mockStore.get.mockReturnValue(
      snapshotWith([{ id: 'my-model', contextWindowTokens: 200_000 }]),
    );

    expect(resolveUserContextWindowOverride('openai-compatible/my-model', 'my-model')).toBe(200_000);
  });

  // info 测试用例: 无匹配条目返回 undefined
  it('无匹配条目返回 undefined', () => {
    mockStore.get.mockReturnValue(
      snapshotWith([{ id: 'other-model', contextWindowTokens: 128_000 }]),
    );

    expect(resolveUserContextWindowOverride('openai-compatible/my-model', 'my-model')).toBeUndefined();
  });

  // info 测试用例: 小数值向下取整
  it('小数值向下取整', () => {
    mockStore.get.mockReturnValue(
      snapshotWith([{ id: 'my-model', contextWindowTokens: 200_000.9 }]),
    );

    expect(resolveUserContextWindowOverride('my-model', 'my-model')).toBe(200_000);
  });
});

// info 非法值与异常防御
describe('resolveUserContextWindowOverride 防御', () => {
  // info 测试用例: 非法窗口值返回 undefined
  it('非法窗口值返回 undefined', () => {
    mockStore.get.mockReturnValue(
      snapshotWith([{ id: 'my-model', contextWindowTokens: 0 }]),
    );
    expect(resolveUserContextWindowOverride('my-model', 'my-model')).toBeUndefined();

    mockStore.get.mockReturnValue(
      snapshotWith([{ id: 'my-model', contextWindowTokens: -5 }]),
    );
    expect(resolveUserContextWindowOverride('my-model', 'my-model')).toBeUndefined();

    mockStore.get.mockReturnValue(
      snapshotWith([{ id: 'my-model', contextWindowTokens: '200000' }]),
    );
    expect(resolveUserContextWindowOverride('my-model', 'my-model')).toBeUndefined();
  });

  // info 测试用例: 快照缺 models/entries 时返回 undefined
  it('快照缺 models/entries 时返回 undefined', () => {
    mockStore.get.mockReturnValue({});
    expect(resolveUserContextWindowOverride('my-model', 'my-model')).toBeUndefined();

    mockStore.get.mockReturnValue(undefined);
    expect(resolveUserContextWindowOverride('my-model', 'my-model')).toBeUndefined();
  });

  // info 测试用例: store 读取抛异常时返回 undefined（fail-open 回退模式规则）
  it('store 读取抛异常时返回 undefined', () => {
    mockStore.get.mockImplementation(() => {
      throw new Error('store unavailable');
    });

    expect(resolveUserContextWindowOverride('my-model', 'my-model')).toBeUndefined();
  });
});

// info 能力段构造
describe('overrideContextWindowCaps', () => {
  // info 测试用例: 已配置时返回覆盖段
  it('已配置时返回覆盖段', () => {
    mockStore.get.mockReturnValue(
      snapshotWith([{ id: 'my-model', contextWindowTokens: 131_072 }]),
    );

    expect(overrideContextWindowCaps('my-model', 'my-model')).toEqual({ contextWindow: 131_072 });
  });

  // info 测试用例: 未配置时返回空对象（不覆盖模式规则值）
  it('未配置时返回空对象（不覆盖模式规则值）', () => {
    mockStore.get.mockReturnValue(snapshotWith([]));

    expect(overrideContextWindowCaps('my-model', 'my-model')).toEqual({});
  });
});
