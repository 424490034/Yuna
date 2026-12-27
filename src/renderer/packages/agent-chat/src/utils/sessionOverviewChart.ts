/** 会话总览图表几何计算：纯函数，供增量/时间线图表共用。 */
import type { SessionContextTimelinePoint } from './sessionContextTimeline';

/** 图表坐标系宽度 */
export const OVERVIEW_CHART_VIEW_WIDTH = 100;
/** 图表坐标系高度 */
export const OVERVIEW_CHART_VIEW_HEIGHT = 40;
/** 绘图区水平留白 */
const HORIZONTAL_PADDING = 1;
/** 增量零轴位置 */
const DELTA_BASELINE = OVERVIEW_CHART_VIEW_HEIGHT / 2;

/** 图表柱体类别 */
export type OverviewChartBarKind = 'positive' | 'negative' | 'total' | 'zero';

/** 单根柱体几何 */
export interface OverviewChartBar {
	/** 稳定 key */
	readonly key: string;
	/** 对应时间线点 */
	readonly point: SessionContextTimelinePoint;
	/** 在柱列表中的下标 */
	readonly index: number;
	/** 柱左边界 */
	readonly x: number;
	/** 柱上边界 */
	readonly y: number;
	/** 柱宽 */
	readonly width: number;
	/** 柱高 */
	readonly height: number;
	/** 柱中心横坐标 */
	readonly centerX: number;
	/** 柱体类别 */
	readonly kind: OverviewChartBarKind;
	/** 是否带压缩标记 */
	readonly compaction: boolean;
	/** 压缩标记圆点纵坐标 */
	readonly compactionY: number;
}

/** 图表几何结果 */
export interface OverviewChartGeometry {
	/** 模式 */
	readonly mode: 'delta' | 'total';
	/** 坐标系宽 */
	readonly viewWidth: number;
	/** 坐标系高 */
	readonly viewHeight: number;
	/** 柱体列表 */
	readonly bars: readonly OverviewChartBar[];
	/** 纵轴刻度（从上到下） */
	readonly tickValues: readonly number[];
	/** 最小值（用于刻度位置） */
	readonly minValue: number;
	/** 最大值（用于刻度位置） */
	readonly maxValue: number;
}

/** 图表几何入参 */
export interface BuildOverviewChartGeometryInput {
	/** 图表模式 */
	readonly mode: 'delta' | 'total';
	/** 时间线数据 */
	readonly points: readonly SessionContextTimelinePoint[];
}

/** 浮层命中检测所需的矩形信息 */
export interface OverviewChartRect {
	/** 左边界（视口坐标） */
	readonly left: number;
	/** 宽度 */
	readonly width: number;
}

/** 生成三/五档纵轴刻度（非负最大值） */
function buildTicks(mode: 'delta' | 'total', maxAbs: number): number[] {
	if (mode === 'delta') {
		return [maxAbs, maxAbs / 2, 0, -maxAbs / 2, -maxAbs];
	}
	return [maxAbs, maxAbs / 2, 0];
}

/** 构建图表几何（空数据返回空柱与空刻度） */
export function buildOverviewChartGeometry(input: BuildOverviewChartGeometryInput): OverviewChartGeometry {
	/** 参与绘制的点 */
	const measured = input.points.filter((point) =>
		input.mode === 'delta' ? point.deltaTokens !== null : point.promptTokens !== null,
	);
	if (measured.length === 0) {
		return {
			mode: input.mode,
			viewWidth: OVERVIEW_CHART_VIEW_WIDTH,
			viewHeight: OVERVIEW_CHART_VIEW_HEIGHT,
			bars: [],
			tickValues: [],
			minValue: 0,
			maxValue: 0,
		};
	}
	/** 最大绝对量（避免除以 0） */
	const maxAbsValue = Math.max(
		1,
		...measured.map((point) =>
			input.mode === 'delta' ? Math.abs(point.deltaTokens ?? 0) : Math.abs(point.promptTokens ?? 0),
		),
	);
	/** 可用宽度 */
	const plotWidth = OVERVIEW_CHART_VIEW_WIDTH - HORIZONTAL_PADDING * 2;
	/** 每柱步距 */
	const stride = plotWidth / measured.length;
	/** 柱宽（限制范围并保留间距） */
	const width = Math.max(0.5, Math.min(4.5, stride * 0.62));
	const bars = measured.map((point, index): OverviewChartBar => {
		const centerX = HORIZONTAL_PADDING + stride * (index + 0.5);
		const x = centerX - width / 2;
		if (input.mode === 'delta') {
			const delta = point.deltaTokens ?? 0;
			const height =
				delta === 0
					? 0.5
					: Math.max(0.5, (Math.abs(delta) / maxAbsValue) * (DELTA_BASELINE - 2));
			const kind: OverviewChartBarKind = delta > 0 ? 'positive' : delta < 0 ? 'negative' : 'zero';
			const y = delta < 0 ? DELTA_BASELINE : delta > 0 ? DELTA_BASELINE - height : DELTA_BASELINE - 0.25;
			return {
				key: `${point.turn}:${point.step}`,
				point,
				index,
				x,
				y,
				width,
				height,
				centerX,
				kind,
				compaction: point.compaction !== undefined,
				compactionY: Math.max(1.5, y - 2.5),
			};
		}
		const promptTokens = point.promptTokens ?? 0;
		const height = Math.max(0.5, (Math.abs(promptTokens) / maxAbsValue) * (OVERVIEW_CHART_VIEW_HEIGHT - 2));
		const y = OVERVIEW_CHART_VIEW_HEIGHT - height;
		return {
			key: `${point.turn}:${point.step}`,
			point,
			index,
			x,
			y,
			width,
			height,
			centerX,
			kind: 'total',
			compaction: point.compaction !== undefined,
			compactionY: Math.max(1.5, y - 2.5),
		};
	});
	return {
		mode: input.mode,
		viewWidth: OVERVIEW_CHART_VIEW_WIDTH,
		viewHeight: OVERVIEW_CHART_VIEW_HEIGHT,
		bars,
		tickValues: buildTicks(input.mode, maxAbsValue),
		minValue: input.mode === 'delta' ? -maxAbsValue : 0,
		maxValue: maxAbsValue,
	};
}

/** 根据指针横坐标找到最近柱子的下标（无柱或非正宽度返回 null） */
export function findNearestBarIndex(
	clientX: number,
	rect: OverviewChartRect,
	geometry: OverviewChartGeometry,
): number | null {
	if (geometry.bars.length === 0 || rect.width <= 0 || !Number.isFinite(clientX)) {
		return null;
	}
	/** 坐标系内横坐标 */
	const viewX = Math.min(
		OVERVIEW_CHART_VIEW_WIDTH,
		Math.max(0, ((clientX - rect.left) / rect.width) * OVERVIEW_CHART_VIEW_WIDTH),
	);
	/** 当前最近距离 */
	let bestDistance = Number.POSITIVE_INFINITY;
	/** 最近柱下标 */
	let bestIndex: number | null = null;
	for (const bar of geometry.bars) {
		/** 到柱中心的距离 */
		const distance = Math.abs(bar.centerX - viewX);
		if (distance < bestDistance) {
			bestDistance = distance;
			bestIndex = bar.index;
		}
	}
	return bestIndex;
}

/** 根据纵轴值计算在坐标系中的高度（供刻度定位测试/组件使用） */
export function chartValueToY(value: number, geometry: OverviewChartGeometry): number {
	if (geometry.mode === 'delta') {
		const maxAbs = Math.max(1, Math.abs(geometry.maxValue));
		return DELTA_BASELINE - (value / maxAbs) * (DELTA_BASELINE - 2);
	}
	const maxValue = Math.max(1, geometry.maxValue);
	return OVERVIEW_CHART_VIEW_HEIGHT - (value / maxValue) * (OVERVIEW_CHART_VIEW_HEIGHT - 2);
}
