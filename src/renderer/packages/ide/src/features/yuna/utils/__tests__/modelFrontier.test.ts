/**
 * modelFrontier 单测：双评分齐全才可散点，缺失显式降级列表。
 */

import { buildModelFrontier, type FrontierModelInput } from '../../../../../../agent-chat/src/utils/modelFrontier';

/** 构造前沿行 */
function model(input: Partial<FrontierModelInput> & { id: string }): FrontierModelInput {
	return { label: input.id, providerLabel: 'p', ...input };
}

describe('buildModelFrontier', () => {
	it('全部具备双评分时可散点并按 intelligence 降序', () => {
		const view = buildModelFrontier([
			model({ id: 'a', intelligence: 10, speed: 30 }),
			model({ id: 'b', intelligence: 30, speed: 20 }),
			model({ id: 'c', intelligence: 20, speed: 25 }),
		]);
		expect(view.chartable).toBe(true);
		expect(view.scoredCount).toBe(3);
		expect(view.models.map((m) => m.id)).toEqual(['b', 'c', 'a']);
	});

	it('任一模型缺 speed 时降级列表', () => {
		const view = buildModelFrontier([
			model({ id: 'a', intelligence: 10, speed: 30 }),
			model({ id: 'b', intelligence: 30 }),
		]);
		expect(view.chartable).toBe(false);
		expect(view.scoredCount).toBe(1);
		expect(view.models.map((m) => m.id)).toEqual(['a', 'b']);
	});

	it('无评分时按展示名排序且不可散点', () => {
		const view = buildModelFrontier([model({ id: 'z' }), model({ id: 'm' })]);
		expect(view.chartable).toBe(false);
		expect(view.models.map((m) => m.id)).toEqual(['m', 'z']);
	});

	it('空输入不可散点', () => {
		const view = buildModelFrontier([]);
		expect(view.chartable).toBe(false);
		expect(view.scoredCount).toBe(0);
		expect(view.models).toEqual([]);
	});
});
