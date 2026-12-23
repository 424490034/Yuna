/**
 * 底部 TODO 面板的阶段窗口选择（纯函数）。
 *
 * 下游 TODO 是扁平列表、没有显式阶段字段，因此这里按状态把列表切成「已完成段 / 未完成段」：
 * 首个未完成项即当前阶段锚点，锚点向后连续未完成的条目构成当前阶段；
 * 折叠时只展示「最近完成上下文 + 当前阶段 + 后续若干条」，展开时返回全量。
 *
 * 折叠窗口的两条硬约束：
 *  - in_progress 条目永不被裁掉（活跃任务必须始终可见）；
 *  - 全完成列表没有锚点，退化为末尾若干条回顾窗口。
 */

/** 窗口选择所需的 TODO 最小形状 */
export type TodoStageWindowStatusItem = {
	status: 'pending' | 'in_progress' | 'completed';
};

/** 窗口选择参数 */
export type TodoStageWindowOptions = {
	/** 是否展开：true 返回全量且不隐藏任何条目 */
	expanded: boolean;
	/** 当前阶段最多展示的条目数（in_progress 不计入裁剪） */
	currentStageLimit?: number;
	/** 当前阶段之后额外预览的条目数 */
	followingLimit?: number;
	/** 当前阶段上方保留的最近完成条目数 */
	recentCompletedLimit?: number;
};

/** 窗口选择结果 */
export type TodoStageWindowResult<T extends TodoStageWindowStatusItem> = {
	/** 窗口内条目（保持原始顺序） */
	items: T[];
	/** 全部条目数 */
	total: number;
	/** 已完成条目数 */
	completed: number;
	/** 折叠隐藏的条目数（展开时恒为 0） */
	hidden: number;
	/** 当前阶段锚点下标（首个未完成项；全完成时为 -1） */
	activeIndex: number;
};

/** 当前阶段默认最多展示条目数 */
const DEFAULT_CURRENT_STAGE_LIMIT = 5;

/** 当前阶段之后默认预览条目数 */
const DEFAULT_FOLLOWING_LIMIT = 4;

/** 当前阶段上方默认保留完成条目数 */
const DEFAULT_RECENT_COMPLETED_LIMIT = 1;

/** 归一化可选上限：非法或非正数回落到默认值 */
function normalizeLimit(value: number | undefined, fallback: number): number {
	if (value === undefined || !Number.isFinite(value) || value <= 0) {
		return fallback;
	}
	return Math.floor(value);
}

/** 查找当前阶段锚点：首个未完成项下标，全完成返回 -1 */
function findActiveIndex(todos: readonly TodoStageWindowStatusItem[]): number {
	for (let index = 0; index < todos.length; index += 1) {
		if (todos[index]!.status !== 'completed') {
			return index;
		}
	}
	return -1;
}

/** 裁剪当前阶段：先取前 limit 条，再把后续被裁掉的 in_progress 补回，保持原始顺序 */
function capCurrentStage<T extends TodoStageWindowStatusItem>(
	stage: readonly T[],
	limit: number
): T[] {
	if (stage.length <= limit) {
		return stage.slice();
	}
	const shown = stage.slice(0, limit);
	for (let index = limit; index < stage.length; index += 1) {
		if (stage[index]!.status === 'in_progress') {
			shown.push(stage[index]!);
		}
	}
	return shown;
}

/**
 * 计算底部 TODO 的展示窗口。
 *
 * 折叠规则：
 *  1. 锚点 = 首个未完成项；
 *  2. 最近完成上下文 = 锚点前最近的若干条已完成项；
 *  3. 当前阶段 = 锚点起连续未完成的一段，按上限裁剪但保留全部 in_progress；
 *  4. 后续预览 = 当前阶段结束后的若干条。
 *
 * 全完成时取末尾若干条作为回顾窗口；空列表直接返回空结果。
 *
 * @param todos 原始 TODO 列表
 * @param options 窗口参数
 * @returns 窗口条目与 total/completed/hidden 计数
 */
export function selectTodoStageWindow<T extends TodoStageWindowStatusItem>(
	todos: readonly T[],
	options: TodoStageWindowOptions
): TodoStageWindowResult<T> {
	const total = todos.length;
	const completed = todos.reduce(
		(count, todo) => (todo.status === 'completed' ? count + 1 : count),
		0
	);

	if (total === 0) {
		return { items: [], total: 0, completed: 0, hidden: 0, activeIndex: -1 };
	}

	const activeIndex = findActiveIndex(todos);

	if (options.expanded) {
		return {
			items: todos.slice(),
			total,
			completed,
			hidden: 0,
			activeIndex,
		};
	}

	if (activeIndex < 0) {
		const tail = todos.slice(-DEFAULT_CURRENT_STAGE_LIMIT);
		return {
			items: tail,
			total,
			completed,
			hidden: total - tail.length,
			activeIndex: -1,
		};
	}

	const recentLimit = normalizeLimit(
		options.recentCompletedLimit,
		DEFAULT_RECENT_COMPLETED_LIMIT
	);
	const recentStart = Math.max(0, activeIndex - recentLimit);
	const recent = todos.slice(recentStart, activeIndex);

	let stageEnd = activeIndex;
	while (stageEnd < total && todos[stageEnd]!.status !== 'completed') {
		stageEnd += 1;
	}
	const stageLimit = normalizeLimit(
		options.currentStageLimit,
		DEFAULT_CURRENT_STAGE_LIMIT
	);
	const stageShown = capCurrentStage(todos.slice(activeIndex, stageEnd), stageLimit);

	const followingLimit = normalizeLimit(
		options.followingLimit,
		DEFAULT_FOLLOWING_LIMIT
	);
	const following = todos.slice(stageEnd, stageEnd + followingLimit);

	const items = [...recent, ...stageShown, ...following];

	return {
		items,
		total,
		completed,
		hidden: total - items.length,
		activeIndex,
	};
}
