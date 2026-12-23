/**
 * usageAccountTotals 单测：token 总量、请求数、模型数与活跃天数聚合。
 */

import { computeUsageAccountTotals } from '../../../../../../agent-chat/src/utils/usageAccountTotals';
import type { UsageStatsTokenEvent } from '../../../../../../agent-chat/src/types/ipcTypes';

/** 构造用量事件 */
function event(patch: Partial<UsageStatsTokenEvent> & { at: number }): UsageStatsTokenEvent {
	return { modelId: 'm', input: 0, output: 0, ...patch };
}

describe('computeUsageAccountTotals', () => {
	it('聚合 token、请求数、模型数与活跃天数', () => {
		const day1 = new Date(2024, 0, 1, 10).getTime();
		const day2 = new Date(2024, 0, 2, 10).getTime();
		const totals = computeUsageAccountTotals([
			event({ at: day1, modelId: 'a', input: 100, output: 10 }),
			event({ at: day1, modelId: 'a', input: 50, output: 5 }),
			event({ at: day2, modelId: 'b', input: 20, output: 0 }),
		]);
		expect(totals.tokens).toBe(185);
		expect(totals.requests).toBe(3);
		expect(totals.models).toBe(2);
		expect(totals.activeDays).toBe(2);
	});

	it('缓存读写计入总量且未缓存输入不重复累计', () => {
		const totals = computeUsageAccountTotals([
			event({ at: 1, input: 100, cacheRead: 20, cacheWrite: 10, output: 5 }),
		]);
		expect(totals.tokens).toBe(105);
	});

	it('缺失模型 id 归入 unknown', () => {
		const totals = computeUsageAccountTotals([event({ at: 1, modelId: '' })]);
		expect(totals.models).toBe(1);
	});

	it('空输入返回全零', () => {
		expect(computeUsageAccountTotals([])).toEqual({
			tokens: 0,
			requests: 0,
			models: 0,
			activeDays: 0,
		});
	});
});
