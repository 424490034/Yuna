/**
 * planTodoMatch 单测：计划项与执行态 TODO 的归一化匹配、状态优先级与完成度统计。
 */
import {
	matchPlanToTodos,
	normalizePlanTodoText,
	type PlanTodoMatchPlanItem,
	type PlanTodoMatchTodoItem,
} from '../../../../../../agent-chat/src/utils/planTodoMatch';

/** 构造计划项 */
const plan = (content: string, id = content): PlanTodoMatchPlanItem => ({ id, content });

/** 构造执行项 */
const todo = (
	content: string,
	status: PlanTodoMatchTodoItem['status']
): PlanTodoMatchTodoItem => ({ content, status });

describe('normalizePlanTodoText', () => {
	it('去首尾空白、压缩空白并统一小写', () => {
		expect(normalizePlanTodoText('  Fix   BUG\n\tNow  ')).toBe('fix bug now');
	});

	it('剥离列表前缀、复选标记与反引号', () => {
		expect(normalizePlanTodoText('`- [ ] Fix **Bug**`')).toBe('fix **bug**');
		expect(normalizePlanTodoText('1. [x] Write tests')).toBe('write tests');
		expect(normalizePlanTodoText('• Update docs')).toBe('update docs');
	});
});

describe('matchPlanToTodos', () => {
	it('先全局精确匹配，避免前缀匹配抢占后续精确项', () => {
		const result = matchPlanToTodos(
			[plan('Setup'), plan('Setup DB')],
			[todo('Setup DB extended', 'pending'), todo('Setup', 'completed')]
		);

		expect(result.matched.map((entry) => [entry.planIndex, entry.todoIndex])).toEqual([
			[0, 1],
			[1, 0],
		]);
		expect(result.tally.completed).toBe(1);
	});

	it('精确未命中时回落前缀匹配，再回落包含匹配', () => {
		const result = matchPlanToTodos(
			[plan('实现匹配逻辑'), plan('覆盖测试'), plan('更新文档')],
			[
				todo('实现匹配逻辑实现', 'in_progress'),
				todo('为匹配函数覆盖测试用例', 'completed'),
				todo('更新文档', 'pending'),
			]
		);

		expect(result.matched.map((entry) => entry.planIndex)).toEqual([0, 1, 2]);
		expect(result.matched.map((entry) => entry.status)).toEqual([
			'in_progress',
			'completed',
			'pending',
		]);
		expect(result.unmatched).toEqual([]);
	});

	it('不得重复分配：同内容执行项按状态优先级依次占用', () => {
		const result = matchPlanToTodos(
			[plan('重复任务', 'p0'), plan('重复任务', 'p1'), plan('重复任务', 'p2')],
			[
				todo('重复任务', 'pending'),
				todo('重复任务', 'completed'),
				todo('重复任务', 'in_progress'),
			]
		);

		expect(result.matched.map((entry) => entry.todoIndex)).toEqual([2, 1, 0]);
		expect(result.matched.map((entry) => entry.status)).toEqual([
			'in_progress',
			'completed',
			'pending',
		]);
		expect(new Set(result.matched.map((entry) => entry.todoIndex)).size).toBe(3);
	});

	it('保留计划顺序，未匹配计划项状态为 pending', () => {
		const result = matchPlanToTodos(
			[plan('未匹配甲'), plan('已匹配乙'), plan('未匹配丙')],
			[todo('已匹配乙', 'completed')]
		);

		expect(result.matched).toHaveLength(1);
		expect(result.matched[0]!.planIndex).toBe(1);
		expect(result.unmatched.map((entry) => entry.planIndex)).toEqual([0, 2]);
		expect(result.unmatched.map((entry) => entry.status)).toEqual([
			'pending',
			'pending',
		]);
		expect(result.tally).toEqual({
			total: 3,
			completed: 1,
			inProgress: 0,
			pending: 2,
			matched: 1,
			unmatched: 2,
		});
	});

	it('已匹配项沿用真实状态，不采用计划项自带状态', () => {
		const result = matchPlanToTodos(
			[{ id: 'p1', content: '计划已完成', status: 'completed' }],
			[todo('计划已完成', 'pending')]
		);

		expect(result.matched[0]!.status).toBe('pending');
		expect(result.tally.completed).toBe(0);
		expect(result.tally.pending).toBe(1);
	});

	it('归一化后匹配大小写、空白、列表前缀与反引号差异', () => {
		const result = matchPlanToTodos(
			[plan('`- [ ] Fix   BUG`')],
			[todo('  fix bug  ', 'completed')]
		);

		expect(result.matched).toHaveLength(1);
		expect(result.matched[0]!.status).toBe('completed');
	});

	it('空计划或空执行列表：不匹配且统计为零', () => {
		expect(matchPlanToTodos([], [todo('任务', 'pending')]).tally).toEqual({
			total: 0,
			completed: 0,
			inProgress: 0,
			pending: 0,
			matched: 0,
			unmatched: 0,
		});
		expect(matchPlanToTodos([plan('任务')], []).tally).toEqual({
			total: 1,
			completed: 0,
			inProgress: 0,
			pending: 1,
			matched: 0,
			unmatched: 1,
		});
	});
});
