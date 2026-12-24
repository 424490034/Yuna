/**
 * bottomTodoVisibility 单测：底部 TODO 面板显示门控的四个业务条件。
 *
 * 断言全部落在消费者视角的「面板该不该出现」这一可观测行为上，
 * 不涉及组件内部实现或渲染时序。
 */
import { shouldShowBottomTodoPanel } from '../../../../../../agent-chat/src/utils/bottomTodoVisibility';
import type { BottomTodoStatusItem } from '../../../../../../agent-chat/src/utils/bottomTodoVisibility';

/** 构造 TODO 项 */
const todo = (status: BottomTodoStatusItem['status']): BottomTodoStatusItem => ({ status });

describe('shouldShowBottomTodoPanel', () => {
	it('回合进行中且仍有未完成项：显示', () => {
		const show = shouldShowBottomTodoPanel({
			awaitingReply: true,
			todos: [todo('completed'), todo('in_progress')],
			awaitingUserAction: false,
		});

		expect(show).toBe(true);
	});

	it('回合已结束（awaitingReply=false）：不显示，即便列表仍有未完成项', () => {
		const show = shouldShowBottomTodoPanel({
			awaitingReply: false,
			todos: [todo('in_progress'), todo('pending')],
			awaitingUserAction: false,
		});

		expect(show).toBe(false);
	});

	it('全部任务 completed：不显示（核心回归——任务做完面板必须退场）', () => {
		const show = shouldShowBottomTodoPanel({
			awaitingReply: true,
			todos: [todo('completed'), todo('completed'), todo('completed')],
			awaitingUserAction: false,
		});

		expect(show).toBe(false);
	});

	it('挂起等待用户交互：模型已停手，不显示（核心回归——等门时不得展示进行中）', () => {
		const show = shouldShowBottomTodoPanel({
			awaitingReply: true,
			todos: [todo('completed'), todo('in_progress')],
			awaitingUserAction: true,
		});

		expect(show).toBe(false);
	});

	it('TODO 列表为空：不显示', () => {
		const show = shouldShowBottomTodoPanel({
			awaitingReply: true,
			todos: [],
			awaitingUserAction: false,
		});

		expect(show).toBe(false);
	});

	it('残留 pending 也算未完成：仍显示（不能只认 in_progress）', () => {
		const show = shouldShowBottomTodoPanel({
			awaitingReply: true,
			todos: [todo('completed'), todo('pending')],
			awaitingUserAction: false,
		});

		expect(show).toBe(true);
	});
});
