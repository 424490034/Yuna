import {
  resolveIdeContextWindowTokens,
  type IdeModelEntrySnapshotShape,
  type IdeModelSettingsSnapshotShape,
} from '../modelContextWindowCore';

/** 构造模型条目快照（仅测试所需字段） */
const makeEntry = (contextWindowTokens?: number): IdeModelEntrySnapshotShape => ({
  id: 'm1',
  providerId: 'p1',
  ...(contextWindowTokens !== undefined ? { contextWindowTokens } : {}),
});

/** 构造设置快照（仅测试所需字段） */
const makeSnapshot = (maxContext?: Record<string, unknown>): IdeModelSettingsSnapshotShape => ({
  models: {
    ...(maxContext ? { maxContextByModelId: maxContext } : {}),
  },
});

describe('resolveIdeContextWindowTokens 更大上下文覆盖纯核心', () => {
  it('未开启更大上下文：透传条目配置的上下文窗口', () => {
    const entry = makeEntry(128_000);
    expect(resolveIdeContextWindowTokens(entry, makeSnapshot())).toBe(128_000);
    expect(
      resolveIdeContextWindowTokens(entry, makeSnapshot({ m1: false })),
    ).toBe(128_000);
  });

  it('未配置条目上下文且未开启更大上下文：返回 undefined（消费侧缺省）', () => {
    expect(resolveIdeContextWindowTokens(makeEntry(), makeSnapshot())).toBeUndefined();
  });

  it('开启更大上下文：低于 1M 的配置扩展至 1M', () => {
    const snapshot = makeSnapshot({ m1: true });
    expect(resolveIdeContextWindowTokens(makeEntry(128_000), snapshot)).toBe(1_000_000);
    expect(resolveIdeContextWindowTokens(makeEntry(), snapshot)).toBe(1_000_000);
  });

  it('开启更大上下文：高于 1M 的配置保持原值不缩水', () => {
    expect(
      resolveIdeContextWindowTokens(makeEntry(2_000_000), makeSnapshot({ m1: true })),
    ).toBe(2_000_000);
  });

  it('开关仅作用于对应模型条目', () => {
    const snapshot = makeSnapshot({ other: true });
    expect(resolveIdeContextWindowTokens(makeEntry(128_000), snapshot)).toBe(128_000);
  });
});
