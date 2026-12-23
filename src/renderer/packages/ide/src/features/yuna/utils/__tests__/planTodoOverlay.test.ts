/**
 * planTodoOverlay 单测：执行态 TodoWrite 状态叠加到计划态 todos 的匹配与回落规则。
 */
import { overlayPlanTodoStatuses } from '../../../../../../agent-chat/src/utils/planTodoOverlay';
import type { PlanTodoItem } from '../../../../../../agent-chat/src/utils/planParser';

/** 构造计划 todo */
const plan = (id: string, content: string, status: 'pending' | 'completed' = 'pending'): PlanTodoItem => ({
	id,
	content,
	status,
});

describe('overlayPlanTodoStatuses', () => {
	it('内容归一化命中：忽略大小写与多余空白，拷贝状态', () => {
		const base = [plan('t1', '实现 搜索'), plan('t2', '编写 测试')];
		const out = overlayPlanTodoStatuses(base, [
			{ content: '  实现   搜索 ', status: 'completed' },
			{ content: '编写 测试', status: 'in_progress' },
		]);
		expect(out.map((t) => t.status)).toEqual(['completed', 'pending']);
		expect(out.map((t) => t.id)).toEqual(['t1', 't2']);
	});

	it('全部未命中且长度一致：按序兜底映射', () => {
		const base = [plan('t1', '步骤一'), plan('t2', '步骤二')];
		const out = overlayPlanTodoStatuses(base, [
			{ content: '完全不同的表述 A', status: 'completed' },
			{ content: '完全不同的表述 B', status: 'pending' },
		]);
		expect(out.map((t) => t.status)).toEqual(['completed', 'pending']);
	});

	it('全部未命中且长度不一致：原样返回，不猜', () => {
		const base = [plan('t1', 'a'), plan('t2', 'b')];
		const out = overlayPlanTodoStatuses(base, [{ content: 'x', status: 'completed' }]);
		expect(out).toEqual(base);
	});

	it('执行态为空/null：原样返回（拷贝）', () => {
		const base = [plan('t1', 'a')];
		expect(overlayPlanTodoStatuses(base, null)).toEqual(base);
		expect(overlayPlanTodoStatuses(base, [])).toEqual(base);
	});

	it('只改状态，不增删成员（长度与 id 恒等）', () => {
		const base = [plan('t1', 'a'), plan('t2', 'b'), plan('t3', 'c')];
		const out = overlayPlanTodoStatuses(base, [
			{ content: 'a', status: 'completed' },
			{ content: 'b', status: 'completed' },
			{ content: 'c', status: 'completed' },
			{ content: '多出来的一条', status: 'completed' },
		]);
		expect(out).toHaveLength(3);
		expect(out.map((t) => t.status)).toEqual(['completed', 'completed', 'completed']);
	});

	it('in_progress 回落为 pending（计划面板二态）', () => {
		const base = [plan('t1', 'a', 'completed')];
		const out = overlayPlanTodoStatuses(base, [{ content: 'a', status: 'in_progress' }]);
		expect(out[0]!.status).toBe('pending');
	});
});
