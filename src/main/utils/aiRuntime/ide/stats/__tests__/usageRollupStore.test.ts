/**
 * usageRollupStore 测试：脏小时回扫、落盘重建与范围读口径
 */

import { HOUR_MS, type UsageEventFacts } from '../usageRollupCore';
import {
  EMPTY_ROLLUP_STATE,
  markRollupHourDirty,
  normalizeRollupState,
  readUsageRange,
  rebuildDirtyRollups,
} from '../usageRollupStore';

/** 基准小时起点 */
const HOUR0 = 1_700_000_000_000 - (1_700_000_000_000 % HOUR_MS);

describe('usageRollupStore 小时 rollup 状态', () => {
  it('标记同小时只产生一个脏标记', () => {
    const first = markRollupHourDirty(EMPTY_ROLLUP_STATE, HOUR0 + 1);
    const second = markRollupHourDirty(first, HOUR0 + 2);
    expect(second.dirtyHours).toEqual([HOUR0]);
  });

  it('重建脏小时后清空脏标记并累加同小时事件', () => {
    const events: UsageEventFacts[] = [
      { at: HOUR0 + 1, input: 10, output: 5, cacheRead: 20 },
      { at: HOUR0 + 2, input: 30, output: 15, cacheRead: 40 },
    ];
    const dirty = markRollupHourDirty(EMPTY_ROLLUP_STATE, HOUR0 + 1);
    const rebuilt = rebuildDirtyRollups(dirty, events);
    expect(rebuilt.dirtyHours).toEqual([]);
    expect(rebuilt.rollups[String(HOUR0)]).toMatchObject({
      requests: 2,
      inputTokens: 40,
      outputTokens: 20,
      cacheReadTokens: 60,
    });
  });

  it('脏小时查询回扫原始行并覆盖陈旧 rollup', () => {
    const state = {
      rollups: {
        [String(HOUR0)]: {
          ...EMPTY_ROLLUP_STATE.rollups[String(HOUR0)],
          requests: 99,
        },
      },
      dirtyHours: [HOUR0],
    };
    const events: UsageEventFacts[] = [{ at: HOUR0 + 10, input: 5, output: 5 }];
    const result = readUsageRange(state, events, HOUR0, HOUR0 + HOUR_MS - 1);
    expect(result.facts.requests).toBe(1);
    expect(result.dirtyHoursInRange).toEqual([HOUR0]);
    expect(result.exact).toBe(true);
  });

  it('范围起点残小时使用原始行替换 rollup', () => {
    const state = {
      rollups: {
        [String(HOUR0)]: {
          ...EMPTY_ROLLUP_STATE.rollups[String(HOUR0)],
          requests: 9,
        },
      },
      dirtyHours: [],
    };
    const events: UsageEventFacts[] = [{ at: HOUR0 + 30 * 60 * 1000, input: 2, output: 3 }];
    const result = readUsageRange(state, events, HOUR0 + 15 * 60 * 1000, HOUR0 + 40 * 60 * 1000);
    expect(result.facts.requests).toBe(1);
    expect(result.facts.outputTokens).toBe(3);
  });

  it('无脏小时时直接读 rollup', () => {
    const dirty = markRollupHourDirty(EMPTY_ROLLUP_STATE, HOUR0);
    const rebuilt = rebuildDirtyRollups(dirty, [{ at: HOUR0, input: 1, output: 1 }]);
    const result = readUsageRange(rebuilt, [], HOUR0, HOUR0 + HOUR_MS - 1);
    expect(result.facts.requests).toBe(1);
    expect(result.exact).toBe(true);
  });

  it('规范化非法存储态', () => {
    expect(normalizeRollupState(undefined)).toEqual(EMPTY_ROLLUP_STATE);
    expect(normalizeRollupState({ rollups: null as never, dirtyHours: ['x' as never] })).toEqual(
      EMPTY_ROLLUP_STATE,
    );
  });
});
