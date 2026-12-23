/**
 * 计划态 TODO 与执行态 TODO（TodoWrite）的状态叠加。
 *
 * 计划文档保存 todos 的「成员与顺序」，执行期模型通过 TodoWrite 推进状态；
 * 两者是独立存储。本模块把执行态状态叠加到计划态列表上（只改状态、不增删成员），
 * 使计划面板/计划卡片能跟随模型进度更新。
 */
import type { PlanTodoItem } from './planParser';

/** 执行态 todo（TodoWrite）最小形状：内容 + 状态 */
export type ExecutionTodoItem = {
	content: string;
	status: 'pending' | 'in_progress' | 'completed';
};

/** 归一化用于内容匹配的文本（折叠空白 + 去首尾 + 小写） */
function normalizeTodoText(text: string): string {
	return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** 执行态状态 → 计划面板二态（计划面板仅 completed/pending；in_progress 视为未完成） */
function toBinaryStatus(status: ExecutionTodoItem['status']): 'pending' | 'completed' {
	return status === 'completed' ? 'completed' : 'pending';
}

/**
 * 将执行态 todos 的状态叠加到计划态 todos 上。
 *
 * 匹配规则（逐级回落）：
 * 1. 内容归一化命中 → 拷贝该条状态；
 * 2. 全部未命中且两侧长度一致 → 按序映射（模型被要求整表重写，通常 1:1 对应）；
 * 3. 否则原样返回（不猜、不增删成员）。
 *
 * @param planTodos 计划文档 todos（成员与顺序的真相源）
 * @param execTodos 最近一次 TodoWrite 列表；空/缺失时原样返回
 * @returns 叠加状态后的计划 todos（新数组；成员恒等于 planTodos）
 */
export function overlayPlanTodoStatuses(
	planTodos: readonly PlanTodoItem[],
	execTodos: readonly ExecutionTodoItem[] | null | undefined
): PlanTodoItem[] {
	if (!execTodos || execTodos.length === 0 || planTodos.length === 0) {
		return planTodos.slice();
	}
	const statusByContent = new Map<string, 'pending' | 'completed'>();
	for (const t of execTodos) {
		statusByContent.set(normalizeTodoText(t.content), toBinaryStatus(t.status));
	}
	let contentHits = 0;
	const mapped = planTodos.map((todo) => {
		const hit = statusByContent.get(normalizeTodoText(todo.content));
		if (hit === undefined) {
			return todo;
		}
		contentHits += 1;
		return { ...todo, status: hit };
	});
	if (contentHits > 0) {
		return mapped;
	}
	if (execTodos.length === planTodos.length) {
		return planTodos.map((todo, idx) => ({
			...todo,
			status: toBinaryStatus(execTodos[idx]!.status),
		}));
	}
	return planTodos.slice();
}
