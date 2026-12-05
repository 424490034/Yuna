/**
 * summarySettingsResolveCore 测试 —— 显式摘要输出预算读取
 * 覆盖正式根级键、agent 嵌套键、旧扁平键与 0/非法值自动语义
 */
import {
  resolveCompactionReserveTokensSetting,
  resolveSummaryMaxTokensSetting,
} from '../summarySettingsResolveCore';

describe('resolveSummaryMaxTokensSetting', () => {
  it('优先读取正式根级 compaction.summaryMaxTokens', () => {
    expect(
      resolveSummaryMaxTokensSetting({
        compaction: { summaryMaxTokens: 8_192 },
        agent: {
          compaction: { summaryMaxTokens: 4_096 },
          summaryMaxTokens: 2_048,
        },
      }),
    ).toBe(8_192);
  });

  it('兼容 agent.compaction.summaryMaxTokens 嵌套键', () => {
    expect(
      resolveSummaryMaxTokensSetting({
        agent: { compaction: { summaryMaxTokens: 4_096 } },
      }),
    ).toBe(4_096);
  });

  it('兼容旧扁平键 agent.summaryMaxTokens', () => {
    expect(
      resolveSummaryMaxTokensSetting({
        agent: { summaryMaxTokens: 2_048 },
      }),
    ).toBe(2_048);
  });

  it('0 / 缺省 / 非法值一律视为自动（undefined）', () => {
    expect(resolveSummaryMaxTokensSetting({})).toBeUndefined();
    expect(
      resolveSummaryMaxTokensSetting({ compaction: { summaryMaxTokens: 0 } }),
    ).toBeUndefined();
    expect(
      resolveSummaryMaxTokensSetting({
        compaction: { summaryMaxTokens: Number.NaN },
      }),
    ).toBeUndefined();
    expect(
      resolveSummaryMaxTokensSetting({
        compaction: { summaryMaxTokens: -1024 },
      }),
    ).toBeUndefined();
  });

  it('正数配置向下取整', () => {
    expect(
      resolveSummaryMaxTokensSetting({
        compaction: { summaryMaxTokens: 8_192.9 },
      }),
    ).toBe(8_192);
  });
});

describe('resolveCompactionReserveTokensSetting', () => {
  it('优先读取正式根级 compaction.reserveTokens', () => {
    expect(
      resolveCompactionReserveTokensSetting({
        compaction: { reserveTokens: 40_000 },
        agent: { compaction: { reserveTokens: 30_000 }, reserveTokens: 20_000 },
      }),
    ).toBe(40_000);
  });

  it('兼容 agent.compaction.reserveTokens 与旧扁平键 agent.reserveTokens', () => {
    expect(
      resolveCompactionReserveTokensSetting({
        agent: { compaction: { reserveTokens: 30_000 } },
      }),
    ).toBe(30_000);
    expect(
      resolveCompactionReserveTokensSetting({ agent: { reserveTokens: 20_000 } }),
    ).toBe(20_000);
  });

  it('0 / 缺省 / 非法值视为自动（undefined）', () => {
    expect(resolveCompactionReserveTokensSetting({})).toBeUndefined();
    expect(
      resolveCompactionReserveTokensSetting({ compaction: { reserveTokens: 0 } }),
    ).toBeUndefined();
    expect(
      resolveCompactionReserveTokensSetting({
        compaction: { reserveTokens: Number.NaN },
      }),
    ).toBeUndefined();
  });
});
