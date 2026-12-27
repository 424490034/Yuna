import type { SessionContextTimelinePoint } from '../sessionContextTimeline';
import {
	buildOverviewChartGeometry,
	chartValueToY,
	findNearestBarIndex,
} from '../sessionOverviewChart';

/** 构造时间线点 */
function point(
	turn: number,
	step: number,
	promptTokens: number,
	deltaTokens: number | null,
	compaction?: boolean,
): SessionContextTimelinePoint {
	return {
		turn,
		step,
		promptTokens,
		deltaTokens,
		startedAt: 1000,
		measuredAt: 1100,
		usage: {
			inputTokens: promptTokens,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			outputTokens: 0,
			reasoningTokens: null,
			totalTokens: null,
		},
		...(compaction ? { compaction: { beforeTokens: 10, afterTokens: 2 } } : {}),
	};
}

describe('sessionOverviewChart', () => {
	it('空数据返回空柱与空刻度', () => {
		const geometry = buildOverviewChartGeometry({ mode: 'delta', points: [] });
		expect(geometry.bars).toEqual([]);
		expect(geometry.tickValues).toEqual([]);
	});

	it('增量图区分正负柱并跳过同轮首步，标记压缩点', () => {
		const points = [
			point(1, 0, 100, null),
			point(1, 1, 150, 50),
			point(1, 2, 120, -30, true),
		];
		const geometry = buildOverviewChartGeometry({ mode: 'delta', points });
		expect(geometry.bars.map((bar) => bar.key)).toEqual(['1:1', '1:2']);
		expect(geometry.bars[0]?.kind).toBe('positive');
		expect(geometry.bars[1]?.kind).toBe('negative');
		expect(geometry.bars[1]?.compaction).toBe(true);
		expect(geometry.tickValues).toEqual([50, 25, 0, -25, -50]);
		expect(geometry.bars[0]?.y).toBeLessThan(geometry.bars[1]?.y ?? 0);
		expect(chartValueToY(50, geometry)).toBeLessThan(chartValueToY(0, geometry));
	});

	it('时间线图自底向上缩放并返回三档刻度', () => {
		const points = [point(1, 0, 100, null), point(1, 1, 400, 300, true)];
		const geometry = buildOverviewChartGeometry({ mode: 'total', points });
		expect(geometry.bars).toHaveLength(2);
		expect(geometry.bars[1]?.kind).toBe('total');
		expect(geometry.bars[0]?.height).toBeLessThan(geometry.bars[1]?.height ?? 0);
		expect(geometry.tickValues).toEqual([400, 200, 0]);
	});

	it('按横坐标命中最近柱子，非法宽度返回 null', () => {
		const geometry = buildOverviewChartGeometry({
			mode: 'total',
			points: [point(1, 0, 100, null), point(1, 1, 200, 100), point(1, 2, 150, -50)],
		});
		expect(findNearestBarIndex(0, { left: 0, width: 100 }, geometry)).toBe(0);
		expect(findNearestBarIndex(50, { left: 0, width: 100 }, geometry)).toBe(1);
		expect(findNearestBarIndex(100, { left: 0, width: 100 }, geometry)).toBe(2);
		expect(findNearestBarIndex(50, { left: 0, width: 0 }, geometry)).toBeNull();
	});
});
