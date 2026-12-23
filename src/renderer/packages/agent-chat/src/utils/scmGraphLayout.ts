/**
 * scmGraphLayout — 提交图泳道布局纯函数（入泳道 / 出泳道模型 + 增量续算）。
 *
 * 逐行处理提交：入泳道取上一行的出泳道快照；提交所在泳道由其第一父提交继承，
 * 其余父提交另起新泳道并轮转色板。分页加载时以上一行出泳道与色板游标续算。
 */

/** 泳道色板槽位数量（泳道配色数量） */
export const SCM_GRAPH_COLOR_COUNT = 5;

/** 泳道节点（id = 提交 hash；colorSlot = 色板槽位） */
export interface GraphSwimlane {
	/** 泳道承载的提交 hash */
	id: string;
	/** 色板槽位（0 ~ 4） */
	colorSlot: number;
}

/** 提交行节点类型（HEAD = 当前分支尖端；node = 普通提交） */
export type GraphRowKind = 'HEAD' | 'node';

/** 单行视图模型（渲染与命中测试的唯一数据源） */
export interface GraphRowModel {
	/** 提交 hash */
	hash: string;
	/** 父提交 hash 列表（首父为主线） */
	parents: string[];
	/** 节点类型 */
	kind: GraphRowKind;
	/** 入泳道（来自上一行的出泳道） */
	inputSwimlanes: GraphSwimlane[];
	/** 出泳道（流向下一行） */
	outputSwimlanes: GraphSwimlane[];
	/** 圆点所在列（0 基；不在入泳道内时取末尾追加位） */
	circleIndex: number;
	/** 圆点色板槽位 */
	colorSlot: number;
}

/** 布局状态（分页增量续算） */
export interface GraphLayoutState {
	/** 上一行的出泳道（下一行的入泳道来源） */
	outputSwimlanes: GraphSwimlane[];
	/** 色板轮转游标（-1 = 尚未分配） */
	colorIndex: number;
}

/** 空状态 */
export const EMPTY_GRAPH_STATE: GraphLayoutState = { outputSwimlanes: [], colorIndex: -1 };

/** 布局输入提交 */
export interface GraphCommitInput {
	/** 提交 hash */
	hash: string;
	/** 父提交 hash 列表 */
	parents: string[];
	/** 是否当前分支尖端（HEAD 节点样式） */
	isHead?: boolean;
}

/** 布局输出 */
export interface GraphLayoutResult {
	/** 逐行视图模型 */
	rows: GraphRowModel[];
	/** 处理完输入后的遗留状态（分页续算入参） */
	state: GraphLayoutState;
}

/** 复制泳道（避免跨行共享引用） */
function cloneLane(lane: GraphSwimlane): GraphSwimlane {
	return { id: lane.id, colorSlot: lane.colorSlot };
}

/**
 * 计算提交图布局：顺序处理拓扑序提交，输出逐行入/出泳道与圆点位置。
 */
export function layoutGraph(
	commits: readonly GraphCommitInput[],
	initialState: GraphLayoutState = EMPTY_GRAPH_STATE,
): GraphLayoutResult {
	let colorIndex = initialState.colorIndex;
	let output: GraphSwimlane[] = initialState.outputSwimlanes.map(cloneLane);
	const rows: GraphRowModel[] = [];

	for (const commit of commits) {
		// 入泳道 = 上一行出泳道快照
		const input = output.map(cloneLane);
		const next: GraphSwimlane[] = [];
		let firstParentAdded = false;

		// 提交所在泳道由第一父提交继承（其余泳道原样传递）
		if (commit.parents.length > 0) {
			for (const lane of input) {
				if (lane.id === commit.hash) {
					if (!firstParentAdded) {
						next.push({ id: commit.parents[0]!, colorSlot: lane.colorSlot });
						firstParentAdded = true;
					}
					continue;
				}
				next.push(cloneLane(lane));
			}
		}

		// 未被继承的父提交另起新泳道（色板轮转）
		for (let i = firstParentAdded ? 1 : 0; i < commit.parents.length; i += 1) {
			colorIndex = (colorIndex + 1) % SCM_GRAPH_COLOR_COUNT;
			next.push({ id: commit.parents[i]!, colorSlot: colorIndex });
		}

		// 圆点位置：命中入泳道则取其列，否则追加到末尾
		const inputIndex = input.findIndex((lane) => lane.id === commit.hash);
		const circleIndex = inputIndex !== -1 ? inputIndex : input.length;
		// 圆点颜色：优先出泳道，其次入泳道，最后回落到首个色板槽
		const colorSlot =
			circleIndex < next.length
				? next[circleIndex]!.colorSlot
				: circleIndex < input.length
					? input[circleIndex]!.colorSlot
					: 0;

		rows.push({
			hash: commit.hash,
			parents: [...commit.parents],
			kind: commit.isHead ? 'HEAD' : 'node',
			inputSwimlanes: input,
			outputSwimlanes: next,
			circleIndex,
			colorSlot,
		});

		output = next;
	}

	return { rows, state: { outputSwimlanes: output.map(cloneLane), colorIndex } };
}
