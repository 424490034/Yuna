/**
 * 底部 TODO 浮动面板的显示门控（纯函数，供 AgentChatPanel 调用）。
 *
 * 面板的唯一退场信号此前只有「回合是否结束」，导致两类场景下任务早已做完、
 * 面板却长期挂在输入框上方不退场：
 *  1. 全部任务 completed 后模型仍在同一回合内继续输出/调用工具，回合尚未收到 done；
 *  2. 模型调用交互门（计划提问、用户输入、审批、错误上限）后主进程挂起等用户，
 *     回合不会结束，最后一次 TodoWrite 快照就此定格。
 *
 * 本模块把「该显示」收敛为四个必须同时成立的业务条件，任一不成立即应退场。
 */

/** TODO 项的最小状态形状（status 取值与 AgentTodoItem 保持同一组三态） */
export type BottomTodoStatusItem = {
	status: 'pending' | 'in_progress' | 'completed';
};

/** 门控入参 */
export type BottomTodoVisibilityInput = {
	/** 会话是否处于等待模型回复（回合未收到 done/error） */
	awaitingReply: boolean;
	/** 当前展示的 TODO 列表（来自 live blocks 或最近一条 assistant 消息） */
	todos: readonly BottomTodoStatusItem[];
	/** 是否正挂起等待用户交互（模型已停手，进度不再自行推进） */
	awaitingUserAction: boolean;
};

/** 是否仍存在未完成任务（pending / in_progress 均算未完成） */
function hasUnfinishedTodo(todos: readonly BottomTodoStatusItem[]): boolean {
	return todos.some((todo) => todo.status !== 'completed');
}

/**
 * 底部 TODO 面板是否应显示。
 *
 * 判定规则（全部成立才显示）：
 *  1. 回合进行中：`awaitingReply` 为真（回合已结束/用户已中止时不再占底部空间）；
 *  2. 列表非空：没有 TODO 就没有面板；
 *  3. 未挂起用户交互：交互门挂起时模型已停手，展示「进行中」是误导；
 *  4. 仍有未完成项：全部 completed 时任务清单已无进度价值。
 *
 * @param input 门控入参
 * @returns 应显示返回 true
 */
export function shouldShowBottomTodoPanel(input: BottomTodoVisibilityInput): boolean {
	if (!input.awaitingReply) {
		return false;
	}

	if (input.todos.length === 0) {
		return false;
	}

	if (input.awaitingUserAction) {
		return false;
	}

	return hasUnfinishedTodo(input.todos);
}
