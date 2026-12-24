/**
 * 模型前沿视图：区分有分与未匹配模型，并计算散点坐标与刻度。
 */

/** 单个模型的前沿输入 */
export interface FrontierModelInput {
	/** 模型 id */
	readonly id: string;
	/** 展示名 */
	readonly label: string;
	/** 供应商展示名 */
	readonly providerLabel: string;
	/** intelligence 评分（缺省表示未提供） */
	readonly intelligence?: number;
	/** speed 评分（缺省表示未提供） */
	readonly speed?: number;
}

/** 散点布局 */
export interface FrontierLayout {
	readonly width: number;
	readonly height: number;
	readonly padding: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
}

/** 绘图区 */
export interface FrontierPlot {
	readonly left: number;
	readonly top: number;
	readonly width: number;
	readonly height: number;
}

/** 已确定坐标的散点 */
export interface ModelFrontierPoint extends FrontierModelInput {
	readonly intelligence: number;
	readonly speed: number;
	readonly x: number;
	readonly y: number;
	readonly labelX: number;
	readonly labelY: number;
	readonly labelAnchor: 'start' | 'end';
}

/** 模型前沿视图 */
export interface ModelFrontierView {
	readonly points: readonly ModelFrontierPoint[];
	readonly unscored: readonly FrontierModelInput[];
	readonly xTicks: readonly number[];
	readonly yTicks: readonly number[];
	readonly plot: FrontierPlot;
}

/** 默认画布与留白 */
export const DEFAULT_FRONTIER_LAYOUT: FrontierLayout = {
	width: 720,
	height: 300,
	padding: { left: 52, right: 28, top: 24, bottom: 38 },
} as const;

/** 判断是否有可画的评分 */
function hasBothScores(model: FrontierModelInput): model is FrontierModelInput & { intelligence: number; speed: number } {
	return (
		typeof model.intelligence === 'number' &&
		Number.isFinite(model.intelligence) &&
		typeof model.speed === 'number' &&
		Number.isFinite(model.speed) &&
		model.speed > 0
	);
}

/** 取 1 / 2 / 5 × 10^n 形状的整齐步长 */
function niceStep(rawStep: number): number {
	if (!Number.isFinite(rawStep) || rawStep <= 0) {
		return 1;
	}
	const exponent = Math.floor(Math.log10(rawStep));
	const fraction = rawStep / 10 ** exponent;
	const multiplier = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
	return multiplier * 10 ** exponent;
}

/** 去掉浮点尾巴 */
function roundTick(value: number): number {
	return Number(value.toFixed(6));
}

/** 计算覆盖数据范围且不退化为一根线的刻度 */
function buildTicks(
	minValue: number,
	maxValue: number,
	options: { zeroBased: boolean; targetCount: number },
): { ticks: number[]; low: number; high: number } {
	if (minValue === undefined || maxValue === undefined) {
		return { ticks: [], low: 0, high: 1 };
	}
	let low: number;
	let high: number;
	if (options.zeroBased) {
		low = 0;
		high = Math.max(maxValue, 0);
		if (high === 0) {
			high = 1;
		}
	} else {
		const spread = maxValue - minValue;
		const pad = spread > 0 ? spread * 0.08 : Math.max(Math.abs(maxValue) * 0.05, 1);
		low = minValue - pad;
		high = maxValue + pad;
	}
	const step = niceStep((high - low) / Math.max(1, options.targetCount - 1));
	const tickStart = Math.floor(low / step) * step;
	let tickEnd = Math.ceil(high / step) * step;
	if (tickStart === tickEnd) {
		tickEnd = tickStart + step;
	}
	const ticks: number[] = [];
	for (let value = tickStart, guard = 0; value <= tickEnd + step * 1e-6 && guard < 32; value += step, guard++) {
		ticks.push(roundTick(value));
	}
	return { ticks, low: tickStart, high: tickEnd };
}

/** 将数值夹在范围内 */
function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}

/**
 * 组装前沿视图：双评分模型进入散点，其余进入未匹配列表。
 */
export function buildModelFrontier(
	models: readonly FrontierModelInput[],
	layout: FrontierLayout = DEFAULT_FRONTIER_LAYOUT,
): ModelFrontierView {
	const scored = models.filter(hasBothScores);
	const unscored = models.filter((model) => !hasBothScores(model)).sort((a, b) => a.label.localeCompare(b.label));
	const plot: FrontierPlot = {
		left: layout.padding.left,
		top: layout.padding.top,
		width: Math.max(1, layout.width - layout.padding.left - layout.padding.right),
		height: Math.max(1, layout.height - layout.padding.top - layout.padding.bottom),
	};
	if (scored.length === 0) {
		return { points: [], unscored, xTicks: [], yTicks: [], plot };
	}
	const xRange = buildTicks(
		Math.min(...scored.map((model) => model.speed)),
		Math.max(...scored.map((model) => model.speed)),
		{ zeroBased: true, targetCount: 5 },
	);
	const yRange = buildTicks(
		Math.min(...scored.map((model) => model.intelligence)),
		Math.max(...scored.map((model) => model.intelligence)),
		{ zeroBased: false, targetCount: 5 },
	);
	const xSpan = xRange.high - xRange.low || 1;
	const ySpan = yRange.high - yRange.low || 1;
	const points: ModelFrontierPoint[] = [...scored]
		.sort((a, b) => b.intelligence - a.intelligence || a.label.localeCompare(b.label) || a.id.localeCompare(b.id))
		.map((model) => {
			const x = plot.left + ((model.speed - xRange.low) / xSpan) * plot.width;
			const y = plot.top + plot.height - ((model.intelligence - yRange.low) / ySpan) * plot.height;
			const anchorOnRight = x > plot.left + plot.width - 96;
			const labelAnchor: 'start' | 'end' = anchorOnRight ? 'end' : 'start';
			const labelX = clamp(x + (anchorOnRight ? -8 : 8), plot.left, plot.left + plot.width);
			let labelY = y - 7;
			if (labelY < plot.top + 12) {
				labelY = Math.min(y + 16, plot.top + plot.height);
			}
			return {
				...model,
				intelligence: model.intelligence,
				speed: model.speed,
				x,
				y,
				labelX,
				labelY: clamp(labelY, plot.top, plot.top + plot.height),
				labelAnchor,
			};
		});
	return { points, unscored, xTicks: xRange.ticks, yTicks: yRange.ticks, plot };
}
