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

  // info 测试用例: 条目 requestName 尾段等于纯模型名时命中（渲染层条目 id 为 uuid 的真实数据形状）
  it('条目 requestName 尾段等于纯模型名时命中', () => {
    mockStore.get.mockReturnValue(
      snapshotWith([
        {
          id: 'dfa1e60c-483d-4b86-ad59-61e27ae2243f',
          requestName: 'custom-gw-6iz4mw/deepseek-v4-flash',
          contextWindowTokens: 12_345,
        },
      ]),
    );

    expect(
      resolveUserContextWindowOverride('custom-customgw/deepseek-v4-flash', 'deepseek-v4-flash'),
    ).toBe(12_345);
  });

  // info 测试用例: 条目 requestName 全串等于 modelRef 时命中
  it('条目 requestName 全串等于 modelRef 时命中', () => {
    mockStore.get.mockReturnValue(
      snapshotWith([
        {
          id: 'uuid-entry',
          requestName: 'custom-customgw/deepseek-v4-flash',
          contextWindowTokens: 64_000,
        },
      ]),
    );

    expect(
      resolveUserContextWindowOverride('custom-customgw/deepseek-v4-flash', 'deepseek-v4-flash'),
    ).toBe(64_000);
  });

  // info 测试用例: requestName 尾段不匹配时不命中
  it('requestName 尾段不匹配时不命中', () => {
    mockStore.get.mockReturnValue(
      snapshotWith([
        {
          id: 'uuid-entry',
          requestName: 'custom-gw-6iz4mw/other-model',
          contextWindowTokens: 12_345,
        },
      ]),
    );

    expect(
      resolveUserContextWindowOverride('custom-customgw/deepseek-v4-flash', 'deepseek-v4-flash'),
    ).toBeUndefined();
  });

  // info 测试用例: 多个同名条目时跳过未配置窗口的条目，取已配置者
  it('多个同名条目时跳过未配置窗口的条目，取已配置者', () => {
    mockStore.get.mockReturnValue(
      snapshotWith([
        {
          id: 'deepseek-cdp-model',
          requestName: 'custom-gw-6iz4mw/deepseek-v4-flash',
        },
        {
          id: 'dfa1e60c-483d-4b86-ad59-61e27ae2243f',
          requestName: 'custom-customb2/deepseek-v4-flash',
          contextWindowTokens: 12_345,
        },
      ]),
    );

    expect(
      resolveUserContextWindowOverride('custom-customgw/deepseek-v4-flash', 'deepseek-v4-flash'),
    ).toBe(12_345);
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
