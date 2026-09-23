/**
 * scmGraphLayout — 提交图泳道计算纯函数（父泳道优先 + 空闲回收的增量布局）。
 *
 * 输入拓扑序提交（父先于子，git log --topo-order 保证），输出每行的泳道位置与
 * 连线段；支持增量输入（上一页遗留 lanes 状态续算，Graph 分页滚动加载用）。
 * 泳道复用规则：提交优先占用父代泳道；首个空闲泳道回收；否则追加新泳道。
 */

/** 布局输入提交（logGraph 返回形状的子集） */
export interface GraphCommitInput {
	hash: string;
	parents: string[];
}

/** 单行布局结果 */
export interface GraphNodeLayout {
	hash: string;
	/** 节点所在泳道（0-based） */
	lane: number;
	/** 处理前泳道快照（槽位 → head hash；undefined = 空闲） */
	beforeLanes: Array<string | undefined>;
	/** 处理后泳道快照（本行下半部分的连线依据） */
	afterLanes: Array<string | undefined>;
	/** 上方指向本提交的槽位（入边弯折起点） */
	inLanes: number[];
	/** 出边目标槽位（parent 各自的泳道；与 parents 顺序对应） */
	outLanes: number[];
	/** 本行渲染泳道总数 */
	laneCount: number;
}

/** 布局状态（增量续算的遗留泳道） */
export interface GraphLayoutState {
	/** 各泳道当前 head hash（undefined = 空闲） */
	lanes: Array<string | undefined>;
}

/** 布局输出 */
export interface GraphLayoutResult {
	nodes: GraphNodeLayout[];
	/** 处理完所有输入后的遗留状态（分页续算入参） */
	state: GraphLayoutState;
}

/** 空状态 */
export const EMPTY_GRAPH_STATE: GraphLayoutState = { lanes: [] };

/**
 * 计算提交图布局：顺序处理拓扑序提交，输出逐行泳道与连线段。
 */
export function layoutGraph(
	commits: readonly GraphCommitInput[],
	initialState: GraphLayoutState = EMPTY_GRAPH_STATE,
): GraphLayoutResult {
	const lanes: Array<string | undefined> = [...initialState.lanes];
	const nodes: GraphNodeLayout[] = [];

	for (const commit of commits) {
		const beforeLanes = [...lanes];
		// 上方指向本提交的槽位（parent 预留位）
		const inLanes: number[] = [];
		for (let i = 0; i < lanes.length; i += 1) {
			if (lanes[i] === commit.hash) {
				inLanes.push(i);
			}
		}

		// 节点泳道：优先复用首个入边槽位；否则回收空闲槽位或追加
		let lane: number;
		if (inLanes.length > 0) {
			lane = inLanes[0]!;
			for (const extra of inLanes.slice(1)) {
				lanes[extra] = undefined;
			}
		} else {
			lane = lanes.findIndex((h) => h === undefined);
			if (lane < 0) {
				lane = lanes.length;
			}
		}
		lanes[lane] = undefined;

		// 出边：第一父继承本泳道；其余父占用既有槽位（合并线）或空闲/新槽位
		const outLanes: number[] = [];
		for (let pi = 0; pi < commit.parents.length; pi += 1) {
			const parent = commit.parents[pi]!;
			const existing = lanes.indexOf(parent);
			if (existing >= 0) {
				outLanes.push(existing);
				continue;
			}
			let target: number;
			if (pi === 0) {
				// 第一父：本泳道已清空，直接继承
				target = lane;
			} else {
				target = lanes.findIndex((h) => h === undefined);
				if (target < 0) {
					target = lanes.length;
				}
			}
			lanes[target] = parent;
			outLanes.push(target);
		}

		nodes.push({
			hash: commit.hash,
			lane,
			beforeLanes,
			afterLanes: [...lanes],
			inLanes,
			outLanes,
			laneCount: lanes.length,
		});
	}

	// 遗留状态：仅保留非空槽位（压缩空闲，供下一页续算）
	return { nodes, state: { lanes: lanes.filter((h): h is string => h !== undefined) } };
}
