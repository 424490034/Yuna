/**
 * scmGraphRender — 提交图泳道几何计算（纯函数，输出 SVG 路径与圆点描述）。
 *
 * 几何与源码管理视图的提交图渲染保持一致：泳道宽 11px、行高 22px、
 * 曲线半径 5px、节点圆半径 4px、描边宽 2px；汇流与泳道平移均以圆弧过渡。
 */

/** 泳道宽度（px） */
export const SWIMLANE_WIDTH = 11;
/** 单行泳道高度（px） */
export const SWIMLANE_HEIGHT = 22;
/** 泳道平移圆弧半径（px） */
export const SWIMLANE_CURVE_RADIUS = 5;
/** 节点圆半径（px） */
export const CIRCLE_RADIUS = 4;
/** 节点圆描边宽度（px） */
export const CIRCLE_STROKE_WIDTH = 2;

/** 泳道路径（d 为 SVG path 数据；colorSlot 为色板槽位） */
export interface GraphPathShape {
	/** SVG path 数据 */
	d: string;
	/** 描边色板槽位 */
	colorSlot: number;
}

/** 节点圆（实心填充或虚线描边） */
export interface GraphCircleShape {
	/** 圆心 x */
	cx: number;
	/** 圆心 y */
	cy: number;
	/** 半径 */
	r: number;
	/** 填充色板槽位（缺省 = 不填充） */
	fillSlot?: number;
	/** 描边色板槽位（缺省 = 不描边） */
	strokeSlot?: number;
	/** 描边宽度 */
	strokeWidth?: number;
	/** 是否虚线描边 */
	dashed?: boolean;
}

/** 单行泳道几何 */
export interface GraphLaneGeometry {
	/** 连线路径 */
	paths: GraphPathShape[];
	/** 节点圆 */
	circles: GraphCircleShape[];
	/** SVG 宽度（px） */
	width: number;
	/** SVG 高度（px） */
	height: number;
}

/** 泳道节点（id = 提交 hash；colorSlot = 色板槽位） */
interface Lane {
	id: string;
	colorSlot: number;
}

/** 行视图模型（与布局模块的 GraphRowModel 同构，此处按需取字段） */
export interface GraphLaneRow {
	/** 提交 hash */
	hash: string;
	/** 父提交 hash 列表 */
	parents: string[];
	/** 节点类型 */
	kind: 'HEAD' | 'node' | 'incoming-changes' | 'outgoing-changes';
	/** 入泳道 */
	inputSwimlanes: Lane[];
	/** 出泳道 */
	outputSwimlanes: Lane[];
	/** 圆点所在列 */
	circleIndex: number;
	/** 圆点色板槽位 */
	colorSlot: number;
}

/** 在泳道列表中从后向前查找提交所在列（未命中返回 -1） */
function findLastIndex(lanes: readonly Lane[], id: string): number {
	for (let i = lanes.length - 1; i >= 0; i -= 1) {
		if (lanes[i]!.id === id) {
			return i;
		}
	}
	return -1;
}

/**
 * 计算单行泳道几何：入线（上半）、出线（下半）、汇流弧、泳道平移弧与节点圆。
 */
export function buildGraphLaneGeometry(row: GraphLaneRow): GraphLaneGeometry {
	const input = row.inputSwimlanes;
	const output = row.outputSwimlanes;
	const paths: GraphPathShape[] = [];
	const circles: GraphCircleShape[] = [];

	// 圆点所在列：命中入泳道取其列，否则追加到末尾
	const inputIndex = input.findIndex((lane) => lane.id === row.hash);
	const circleIndex = row.circleIndex >= 0 ? row.circleIndex : inputIndex !== -1 ? inputIndex : input.length;
	// 圆点颜色：出泳道优先，其次入泳道，最后回落到首个色板槽
	const circleSlot =
		circleIndex < output.length
			? output[circleIndex]!.colorSlot
			: circleIndex < input.length
				? input[circleIndex]!.colorSlot
				: row.colorSlot;

	let outputSwimlaneIndex = 0;
	for (let index = 0; index < input.length; index += 1) {
		const lane = input[index]!;
		const colorSlot = lane.colorSlot;
		if (lane.id === row.hash) {
			// 当前提交所在泳道：非圆点列时以圆弧汇入圆点列
			if (index !== circleIndex) {
				const d = [
					`M ${SWIMLANE_WIDTH * (index + 1)} 0`,
					`A ${SWIMLANE_WIDTH} ${SWIMLANE_WIDTH} 0 0 1 ${SWIMLANE_WIDTH * index} ${SWIMLANE_WIDTH}`,
					`H ${SWIMLANE_WIDTH * (circleIndex + 1)}`,
				].join(' ');
				paths.push({ d, colorSlot });
			} else {
				outputSwimlaneIndex += 1;
			}
			continue;
		}
		// 非当前提交的泳道：与出泳道同口径时贯穿或平移
		if (outputSwimlaneIndex < output.length && lane.id === output[outputSwimlaneIndex]!.id) {
			if (index === outputSwimlaneIndex) {
				paths.push({ d: `M ${SWIMLANE_WIDTH * (index + 1)} 0 V ${SWIMLANE_HEIGHT}`, colorSlot });
			} else {
				const d = [
					`M ${SWIMLANE_WIDTH * (index + 1)} 0`,
					`V 6`,
					`A ${SWIMLANE_CURVE_RADIUS} ${SWIMLANE_CURVE_RADIUS} 0 0 1 ${SWIMLANE_WIDTH * (index + 1) - SWIMLANE_CURVE_RADIUS} ${SWIMLANE_HEIGHT / 2}`,
					`H ${SWIMLANE_WIDTH * (outputSwimlaneIndex + 1) + SWIMLANE_CURVE_RADIUS}`,
					`A ${SWIMLANE_CURVE_RADIUS} ${SWIMLANE_CURVE_RADIUS} 0 0 0 ${SWIMLANE_WIDTH * (outputSwimlaneIndex + 1)} ${SWIMLANE_HEIGHT / 2 + SWIMLANE_CURVE_RADIUS}`,
					`V ${SWIMLANE_HEIGHT}`,
				].join(' ');
				paths.push({ d, colorSlot });
			}
			outputSwimlaneIndex += 1;
		}
	}

	// 其余父提交：从父泳道折向圆点列（合并提交的第二父及以后）
	for (let i = 1; i < row.parents.length; i += 1) {
		const parentOutputIndex = findLastIndex(output, row.parents[i]!);
		if (parentOutputIndex === -1) {
			continue;
		}
		const d = [
			`M ${SWIMLANE_WIDTH * parentOutputIndex} ${SWIMLANE_HEIGHT / 2}`,
			`A ${SWIMLANE_WIDTH} ${SWIMLANE_WIDTH} 0 0 1 ${SWIMLANE_WIDTH * (parentOutputIndex + 1)} ${SWIMLANE_HEIGHT}`,
			`M ${SWIMLANE_WIDTH * parentOutputIndex} ${SWIMLANE_HEIGHT / 2}`,
			`H ${SWIMLANE_WIDTH * (circleIndex + 1)}`,
		].join(' ');
		paths.push({ d, colorSlot: output[parentOutputIndex]!.colorSlot });
	}

	// 入线（上半段）
	if (inputIndex !== -1) {
		paths.push({
			d: `M ${SWIMLANE_WIDTH * (circleIndex + 1)} 0 V ${SWIMLANE_HEIGHT / 2}`,
			colorSlot: input[inputIndex]!.colorSlot,
		});
	}
	// 出线（下半段）
	if (row.parents.length > 0) {
		paths.push({
			d: `M ${SWIMLANE_WIDTH * (circleIndex + 1)} ${SWIMLANE_HEIGHT / 2} V ${SWIMLANE_HEIGHT}`,
			colorSlot: circleSlot,
		});
	}

	// 节点圆：HEAD 为大圆；传入/传出为同心虚线圆；合并提交为双层圆
	const cx = SWIMLANE_WIDTH * (circleIndex + 1);
	const cy = SWIMLANE_WIDTH;
	if (row.kind === 'HEAD') {
		circles.push({ cx, cy, r: CIRCLE_RADIUS + 3, fillSlot: circleSlot, strokeWidth: CIRCLE_STROKE_WIDTH });
	} else if (row.kind === 'incoming-changes' || row.kind === 'outgoing-changes') {
		circles.push({ cx, cy, r: CIRCLE_RADIUS + 3, fillSlot: circleSlot, strokeWidth: CIRCLE_STROKE_WIDTH });
		circles.push({ cx, cy, r: CIRCLE_RADIUS + 1, fillSlot: circleSlot, strokeWidth: CIRCLE_STROKE_WIDTH + 1 });
		circles.push({ cx, cy, r: CIRCLE_RADIUS + 1, strokeSlot: circleSlot, strokeWidth: CIRCLE_STROKE_WIDTH - 1, dashed: true });
	} else if (row.parents.length > 1) {
		circles.push({ cx, cy, r: CIRCLE_RADIUS + 2, fillSlot: circleSlot, strokeWidth: CIRCLE_STROKE_WIDTH });
		circles.push({ cx, cy, r: CIRCLE_RADIUS - 1, fillSlot: circleSlot, strokeWidth: CIRCLE_STROKE_WIDTH });
	} else {
		circles.push({ cx, cy, r: CIRCLE_RADIUS + 1, fillSlot: circleSlot, strokeWidth: CIRCLE_STROKE_WIDTH });
	}

	return {
		paths,
		circles,
		width: SWIMLANE_WIDTH * (Math.max(input.length, output.length, 1) + 1),
		height: SWIMLANE_HEIGHT,
	};
}
