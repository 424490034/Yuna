/**
 * 计划态 TODO 与执行态 TODO 的内容匹配（纯函数）。
 *
 * 计划文档提供成员与顺序，执行态 TodoWrite 提供真实状态；
 * 本模块只做「计划项 → 执行项」的只读匹配，不增删计划成员、不改写执行状态。
 */

/** 匹配使用的 TODO 状态 */
export type PlanTodoMatchStatus = 'pending' | 'in_progress' | 'completed';

/** 计划项最小形状（id 可选，仅用于调用方稳定渲染） */
export type PlanTodoMatchPlanItem = {
	id?: string;
	content: string;
};

/** 执行项最小形状：内容 + 真实状态 */
export type PlanTodoMatchTodoItem = {
	content: string;
	status: PlanTodoMatchStatus;
};

/** 已匹配计划项：保留计划项与命中的执行项 */
export type PlanTodoMatchedEntry<
	TPlan extends PlanTodoMatchPlanItem,
	TTodo extends PlanTodoMatchTodoItem,
> = {
	planIndex: number;
	planItem: TPlan;
	todoIndex: number;
	todo: TTodo;
	status: PlanTodoMatchStatus;
};

/** 未匹配计划项：展示时按 pending 处理 */
export type PlanTodoUnmatchedEntry<TPlan extends PlanTodoMatchPlanItem> = {
	planIndex: number;
	planItem: TPlan;
	status: 'pending';
};

/** 计划完成度统计 */
export type PlanTodoMatchTally = {
	total: number;
	completed: number;
	inProgress: number;
	pending: number;
	matched: number;
	unmatched: number;
};

/** 匹配结果 */
export type MatchPlanToTodosResult<
	TPlan extends PlanTodoMatchPlanItem,
	TTodo extends PlanTodoMatchTodoItem,
> = {
	matched: PlanTodoMatchedEntry<TPlan, TTodo>[];
	unmatched: PlanTodoUnmatchedEntry<TPlan>[];
	tally: PlanTodoMatchTally;
};

/** 列表前缀/复选标记（可叠加：`- [ ]`、`1.`、`•` 等） */
const LIST_PREFIX_RE = /^(?:[-*+•]|\d+[.)]|\[[ xX]\])\s*/;

/** 状态优先级：进行中优先于已完成，已完成优先于待办 */
const STATUS_PRIORITY: Record<PlanTodoMatchStatus, number> = {
	in_progress: 3,
	completed: 2,
	pending: 1,
};

/** 归一化匹配文本：去反引号、剥列表前缀、压缩空白并小写 */
export function normalizePlanTodoText(text: string): string {
	// info 先去掉反引号，避免代码片段标记造成同义文本无法命中
	let normalized = text.replace(/`/g, '').trim();
	// info 循环剥离可能叠加的列表前缀与复选标记
	while (LIST_PREFIX_RE.test(normalized)) {
		normalized = normalized.replace(LIST_PREFIX_RE, '');
	}
	// info 压缩空白并统一大小写
	return normalized.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** 精确匹配：归一化后完全一致 */
function isExactMatch(planText: string, todoText: string): boolean {
	return planText === todoText;
}

/** 前缀匹配：任一方是另一方的前缀 */
function isPrefixMatch(planText: string, todoText: string): boolean {
	return planText.startsWith(todoText) || todoText.startsWith(planText);
}

/** 包含匹配：任一方包含另一方 */
function isContainsMatch(planText: string, todoText: string): boolean {
	return planText.includes(todoText) || todoText.includes(planText);
}

/** 按级别顺序尝试的匹配器：先精确，再前缀，最后包含 */
const MATCH_TIERS: Array<(planText: string, todoText: string) => boolean> = [
	isExactMatch,
	isPrefixMatch,
	isContainsMatch,
];

/**
 * 将计划项与执行态 TODO 逐项匹配。
 *
 * 匹配规则：
 * 1. 内容归一化后先全局精确匹配，再全局前缀匹配，最后全局包含匹配；
 * 2. 每个执行项最多分配给一个计划项，避免重复点亮；
 * 3. 同一计划项命中多个执行项时，按 in_progress > completed > pending 选状态；
 * 4. 输出保持计划项原始顺序，已匹配项沿用执行项真实状态，未匹配项按 pending。
 *
 * @param planItems 计划项列表（成员与顺序的真相源）
 * @param todos 当前执行态 TODO 列表
 * @returns 匹配/未匹配条目与完成度统计
 */
export function matchPlanToTodos<
	TPlan extends PlanTodoMatchPlanItem,
	TTodo extends PlanTodoMatchTodoItem,
>(
	planItems: readonly TPlan[],
	todos: readonly TTodo[]
): MatchPlanToTodosResult<TPlan, TTodo> {
	// info 预算归一化文本，避免多轮匹配重复计算
	const planTexts = planItems.map((item) => normalizePlanTodoText(item.content));
	const todoTexts = todos.map((item) => normalizePlanTodoText(item.content));
	// info 执行项占用标记，保证每个 todo 最多分配一次
	const assigned = todos.map(() => false);
	// info 计划下标 → 命中的执行项下标
	const matchedTodoByPlan = new Map<number, number>();

	for (const match of MATCH_TIERS) {
		for (let planIndex = 0; planIndex < planItems.length; planIndex += 1) {
			if (matchedTodoByPlan.has(planIndex)) {
				continue;
			}
			const planText = planTexts[planIndex]!;
			if (!planText) {
				continue;
			}
			// info 当前计划项在本级别下的最佳候选
			let bestTodoIndex = -1;
			// info 当前最佳候选的状态优先级
			let bestPriority = 0;
			for (let todoIndex = 0; todoIndex < todos.length; todoIndex += 1) {
				if (assigned[todoIndex]) {
					continue;
				}
				const todoText = todoTexts[todoIndex]!;
				if (!todoText || !match(planText, todoText)) {
					continue;
				}
				const priority = STATUS_PRIORITY[todos[todoIndex]!.status] ?? 0;
				if (priority > bestPriority) {
					bestTodoIndex = todoIndex;
					bestPriority = priority;
				}
			}
			if (bestTodoIndex >= 0) {
				matchedTodoByPlan.set(planIndex, bestTodoIndex);
				assigned[bestTodoIndex] = true;
			}
		}
	}

	// info 已匹配条目（计划顺序）
	const matched: PlanTodoMatchedEntry<TPlan, TTodo>[] = [];
	// info 未匹配条目（计划顺序）
	const unmatched: PlanTodoUnmatchedEntry<TPlan>[] = [];
	// info 完成数
	let completed = 0;
	// info 进行中数
	let inProgress = 0;

	for (let planIndex = 0; planIndex < planItems.length; planIndex += 1) {
		const planItem = planItems[planIndex]!;
		const todoIndex = matchedTodoByPlan.get(planIndex);
		if (todoIndex === undefined) {
			unmatched.push({ planIndex, planItem, status: 'pending' });
			continue;
		}
		const todo = todos[todoIndex]!;
		matched.push({
			planIndex,
			planItem,
			todoIndex,
			todo,
			status: todo.status,
		});
		if (todo.status === 'completed') {
			completed += 1;
		} else if (todo.status === 'in_progress') {
			inProgress += 1;
		}
	}

	const total = planItems.length;

	return {
		matched,
		unmatched,
		tally: {
			total,
			completed,
			inProgress,
			pending: total - completed - inProgress,
			matched: matched.length,
			unmatched: unmatched.length,
		},
	};
}
