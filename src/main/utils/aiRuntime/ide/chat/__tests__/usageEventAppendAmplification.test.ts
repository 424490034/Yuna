/**
 * 用量事件写入放大回归测试
 *
 * 覆盖：逐条追加复用同一数组（不复制整表），仅在超过上限+余量时裁剪一次并保留最新事件。
 */

import { appendUsageEventInPlace, type IdeUsageEvent } from '../usageStatsService';

describe('用量事件原地追加（写放大回归）', () => {
  it('普通追加复用同一数组，不重建整表', () => {
    const events: IdeUsageEvent[] = [{ at: 1, modelId: 'model-a' }];
    const original = events;

    appendUsageEventInPlace(events, { at: 2, modelId: 'model-b' }, { maxEvents: 3, slack: 2 });

    // info 数组引用不变即证明没有整表复制
    expect(events).toBe(original);
    expect(events.map((event) => event.at)).toEqual([1, 2]);
  });

  it('超过上限+余量才裁剪一次并保留最新事件', () => {
    const events: IdeUsageEvent[] = [1, 2, 3, 4].map((at) => ({ at, modelId: 'model' }));
    const original = events;

    // info 追加后长度 5 超过 3+1，裁剪到上限 3
    appendUsageEventInPlace(events, { at: 5, modelId: 'model' }, { maxEvents: 3, slack: 1 });

    expect(events).toBe(original);
    expect(events.map((event) => event.at)).toEqual([3, 4, 5]);
  });

  it('未越过上限+余量边界时继续原地追加', () => {
    const events: IdeUsageEvent[] = [3, 4, 5].map((at) => ({ at, modelId: 'model' }));

    appendUsageEventInPlace(events, { at: 6, modelId: 'model' }, { maxEvents: 3, slack: 1 });

    expect(events.map((event) => event.at)).toEqual([3, 4, 5, 6]);
  });

  it('4 万条连续追加不随存量放大（性能冒烟）', () => {
    const events: IdeUsageEvent[] = [];
    const startedAt = process.hrtime.bigint();

    for (let index = 0; index < 40_000; index += 1) {
      appendUsageEventInPlace(events, { at: index + 1, modelId: 'model' });
    }

    const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    expect(events).toHaveLength(40_000);
    // info 原地追加为 O(1)，即便慢速 CI 也应远低于该预算；旧整表复制路径会线性恶化
    expect(elapsedMs).toBeLessThan(2_000);
  });
});
