/** 各模型份额聚合用例：token 求和、占比与降序、空数据。 */

import { computeModelShares } from '../../../../../../../agent-chat/src/components/settings/SettingsUsageModelShares';
import type { UsageStatsTokenEvent } from '../../../../../../../agent-chat/src/types/ipcTypes';

/** 构造用量事件 */
function event(modelId: string, input: number, output: number): UsageStatsTokenEvent {
	return { at: 1, modelId, input, output };
}

describe('computeModelShares', () => {
	it('按模型求和并计算百分比，降序返回', () => {
		const rows = computeModelShares([
			event('a', 100, 0),
			event('a', 100, 0),
			event('b', 200, 0),
		]);
		expect(rows).toHaveLength(2);
		expect(rows[0]).toMatchObject({ modelId: 'a', tokens: 200 });
		expect(rows[0]!.percent).toBeCloseTo(50, 5);
		expect(rows[1]).toMatchObject({ modelId: 'b', tokens: 200 });
		expect(rows[1]!.percent).toBeCloseTo(50, 5);
	});

	it('空输入返回空数组', () => {
		expect(computeModelShares([])).toEqual([]);
	});

	it('忽略零 token 事件', () => {
		expect(computeModelShares([event('a', 0, 0)])).toEqual([]);
	});

	it('缺失模型 id 归入 unknown', () => {
		const rows = computeModelShares([event('', 10, 0)]);
		expect(rows[0]?.modelId).toBe('unknown');
	});
});
