/**
 * todoStageWindowCore 单测：底部 TODO 阶段窗口的边界行为。
 *
 * 断言只覆盖窗口条目与 total/completed/hidden 计数这类可观测结果，
 * 不依赖组件渲染，也不假设具体样式。
 */
import { selectTodoStageWindow } from '../../../../../../agent-chat/src/utils/todoStageWindowCore';
import type { TodoStageWindowStatusItem } from '../../../../../../agent-chat/src/utils/todoStageWindowCore';

/** 测试条目：带 id 便于断言顺序 */
type Item = TodoStageWindowStatusItem & { id: string };

/** 构造条目列表 */
const makeTodos = (
	...statuses: TodoStageWindowStatusItem['status'][]
): Item[] => statuses.map((status, index) => ({ id: `t${index}`, status }));

describe('selectTodoStageWindow', () => {
	it('空列表：返回空窗口与零计数', () => {
		const result = selectTodoStageWindow([], { expanded: false });

		expect(result.items).toEqual([]);
		expect(result.total).toBe(0);
		expect(result.completed).toBe(0);
		expect(result.hidden).toBe(0);
		expect(result.activeIndex).toBe(-1);
	});

	it('全完成：无锚点，退化为末尾回顾窗口并统计隐藏数', () => {
		const todos = makeTodos(
			'completed',
			'completed',
			'completed',
			'completed',
			'completed',
			'completed',
			'completed',
			'completed'
		);

		const result = selectTodoStageWindow(todos, { expanded: false });

		expect(result.activeIndex).toBe(-1);
		expect(result.completed).toBe(8);
		expect(result.items.map((item) => item.id)).toEqual([
			't3',
			't4',
			't5',
			't6',
			't7',
		]);
		expect(result.hidden).toBe(3);
	});

	it('连续 in_progress：超过阶段上限也不裁剪活跃任务', () => {
		const todos = makeTodos(
			'in_progress',
			'in_progress',
			'in_progress',
			'in_progress',
			'in_progress',
			'in_progress',
			'in_progress'
		);

		const result = selectTodoStageWindow(todos, {
			expanded: false,
			currentStageLimit: 5,
		});

		expect(result.items).toHaveLength(7);
		expect(result.hidden).toBe(0);
		expect(result.activeIndex).toBe(0);
	});

	it('长列表折叠：保留最近完成 + 当前阶段 + 后续预览，隐藏其余', () => {
		const todos = makeTodos(
			'completed',
			'completed',
			'completed',
			'pending',
			'pending',
			'pending',
			'pending',
			'pending',
			'pending',
			'pending',
			'pending',
			'pending',
			'pending',
			'completed',
			'completed',
			'completed',
			'completed',
			'completed'
		);

		const result = selectTodoStageWindow(todos, { expanded: false });

		expect(result.total).toBe(18);
		expect(result.completed).toBe(8);
		expect(result.activeIndex).toBe(3);
		// 最近完成 1 条 + 当前阶段 5 条 + 后续预览 4 条
		expect(result.items.map((item) => item.id)).toEqual([
			't2',
			't3',
			't4',
			't5',
			't6',
			't7',
			't13',
			't14',
			't15',
			't16',
		]);
		expect(result.hidden).toBe(8);
		// 活跃锚点必须仍在窗口内
		expect(result.items.some((item) => item.id === 't3')).toBe(true);
	});

	it('展开：返回全量且不隐藏', () => {
		const todos = makeTodos(
			'completed',
			'completed',
			'pending',
			'pending',
			'pending',
			'pending',
			'pending',
			'pending',
			'pending',
			'pending'
		);

		const collapsed = selectTodoStageWindow(todos, { expanded: false });
		const expanded = selectTodoStageWindow(todos, { expanded: true });

		expect(expanded.items).toHaveLength(todos.length);
		expect(expanded.hidden).toBe(0);
		expect(expanded.activeIndex).toBe(2);
		expect(expanded.completed).toBe(2);
		expect(collapsed.items.length).toBeLessThan(expanded.items.length);
		expect(collapsed.hidden).toBeGreaterThan(0);
	});

	it('自定义上限：后续预览条数生效', () => {
		const todos = makeTodos(
			'in_progress',
			'pending',
			'completed',
			'completed',
			'completed'
		);

		const result = selectTodoStageWindow(todos, {
			expanded: false,
			followingLimit: 1,
		});

		expect(result.items.map((item) => item.id)).toEqual(['t0', 't1', 't2']);
		expect(result.hidden).toBe(2);
	});

	it('已完成分隔后仍有活跃项：锚点前的最近完成作为上下文', () => {
		const todos = makeTodos('completed', 'completed', 'in_progress', 'pending');

		const result = selectTodoStageWindow(todos, {
			expanded: false,
			currentStageLimit: 1,
		});

		expect(result.activeIndex).toBe(2);
		// 阶段上限裁剪掉后续 pending，只保留最近完成 + 活跃 in_progress
		expect(result.items.map((item) => item.id)).toEqual(['t1', 't2']);
		expect(result.hidden).toBe(2);
	});
});
