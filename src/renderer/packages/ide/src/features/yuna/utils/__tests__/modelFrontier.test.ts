/**
 * 模型前沿单测：有分/未匹配划分、排序、坐标范围与刻度。
 */

import { buildModelFrontier, type FrontierModelInput } from '../../../../../../agent-chat/src/utils/modelFrontier';

/** 构造前沿行 */
function model(input: Partial<FrontierModelInput> & { id: string }): FrontierModelInput {
	return { label: input.id, providerLabel: 'p', ...input };
}

describe('buildModelFrontier', () => {
	it('双评分齐全的模型进入散点，按 intelligence 降序，未匹配为空', () => {
		const view = buildModelFrontier([
			model({ id: 'a', intelligence: 10, speed: 30 }),
			model({ id: 'b', intelligence: 30, speed: 20 }),
			model({ id: 'c', intelligence: 20, speed: 25 }),
		]);
		expect(view.points.map((point) => point.id)).toEqual(['b', 'c', 'a']);
		expect(view.points[0]).toMatchObject({ intelligence: 30, speed: 20 });
		expect(view.unscored).toEqual([]);
	});

	it('部分模型缺分时仍绘制有分模型，其余进入未匹配列表', () => {
		const view = buildModelFrontier([
			model({ id: 'a', intelligence: 10, speed: 30 }),
			model({ id: 'b', intelligence: 30 }),
			model({ id: 'c', intelligence: 20, speed: 0 }),
			model({ id: 'e', intelligence: Number.NaN, speed: 40 }),
		]);
		expect(view.points.map((point) => point.id)).toEqual(['a']);
		expect(view.unscored.map((item) => item.id)).toEqual(['b', 'c', 'e']);
	});

	it('无评分时按展示名排序且不生成散点', () => {
		const view = buildModelFrontier([model({ id: 'z', label: 'Z' }), model({ id: 'm', label: 'M' })]);
		expect(view.points).toEqual([]);
		expect(view.unscored.map((item) => item.id)).toEqual(['m', 'z']);
	});

	it('空输入返回空散点与空刻度', () => {
		const view = buildModelFrontier([]);
		expect(view.points).toEqual([]);
		expect(view.unscored).toEqual([]);
		expect(view.xTicks).toEqual([]);
		expect(view.yTicks).toEqual([]);
	});
});

describe('buildModelFrontier 坐标与刻度', () => {
	it('每个有分点的坐标与标签位置都在绘图区内，坐标不是 NaN', () => {
		const view = buildModelFrontier([
			model({ id: 'a', intelligence: 32.4, speed: 233.7 }),
			model({ id: 'b', intelligence: 31.6, speed: 84.3 }),
			model({ id: 'c', intelligence: 27.7, speed: 57.1 }),
		]);
		const { left, top, width, height } = view.plot;
		for (const point of view.points) {
			expect(Number.isFinite(point.x)).toBe(true);
			expect(Number.isFinite(point.y)).toBe(true);
			expect(point.x).toBeGreaterThanOrEqual(left);
			expect(point.x).toBeLessThanOrEqual(left + width);
			expect(point.y).toBeGreaterThanOrEqual(top);
			expect(point.y).toBeLessThanOrEqual(top + height);
			expect(point.labelX).toBeGreaterThanOrEqual(left);
			expect(point.labelX).toBeLessThanOrEqual(left + width);
			expect(point.labelY).toBeGreaterThanOrEqual(top);
			expect(point.labelY).toBeLessThanOrEqual(top + height);
		}
	});

	it('刻度递增并覆盖数据范围，x 轴从 0 开始', () => {
		const view = buildModelFrontier([
			model({ id: 'a', intelligence: 32.4, speed: 233.7 }),
			model({ id: 'b', intelligence: 27.7, speed: 57.1 }),
		]);
		expect(view.xTicks.length).toBeGreaterThanOrEqual(2);
		expect(view.yTicks.length).toBeGreaterThanOrEqual(2);
		expect(view.xTicks[0]).toBe(0);
		expect(view.xTicks.at(-1)).toBeGreaterThanOrEqual(233.7);
		expect(view.yTicks[0]).toBeLessThanOrEqual(27.7);
		expect(view.yTicks.at(-1)).toBeGreaterThanOrEqual(32.4);
		for (const ticks of [view.xTicks, view.yTicks]) {
			for (let index = 1; index < ticks.length; index++) {
				expect(ticks[index]).toBeGreaterThan(ticks[index - 1]);
			}
		}
	});

	it('单点与同值时仍生成非退化坐标范围', () => {
		const view = buildModelFrontier([model({ id: 'solo', intelligence: 32.4, speed: 233.7 })]);
		expect(view.xTicks.length).toBeGreaterThanOrEqual(2);
		expect(view.yTicks.length).toBeGreaterThanOrEqual(2);
		expect(view.xTicks.at(-1)).toBeGreaterThan(233.7);
		expect(view.yTicks[0]).toBeLessThan(32.4);
		expect(view.yTicks.at(-1)).toBeGreaterThan(32.4);
		const only = view.points[0];
		expect(Number.isFinite(only.x)).toBe(true);
		expect(Number.isFinite(only.y)).toBe(true);
	});

	it('极端值仍落在绘图区内且坐标按数据大小排序', () => {
		const view = buildModelFrontier([
			model({ id: 'fast', intelligence: 99, speed: 10000 }),
			model({ id: 'slow', intelligence: 1, speed: 1 }),
		]);
		const fast = view.points.find((point) => point.id === 'fast');
		const slow = view.points.find((point) => point.id === 'slow');
		expect(fast && slow && fast.x > slow.x && fast.y < slow.y).toBe(true);
		const { left, top, width, height } = view.plot;
		for (const point of view.points) {
			expect(point.x).toBeGreaterThanOrEqual(left);
			expect(point.x).toBeLessThanOrEqual(left + width);
			expect(point.y).toBeGreaterThanOrEqual(top);
			expect(point.y).toBeLessThanOrEqual(top + height);
		}
	});
});
