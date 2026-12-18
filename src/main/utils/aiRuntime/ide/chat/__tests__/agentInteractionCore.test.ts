import {
	abortInteractionWaitersForThread,
	listPendingInteractionsForThread,
	resolveApprovalWaitersForAgent,
	resolveMistakeLimit,
	resolvePlanQuestion,
	resolveToolApproval,
	resolveUserInput,
	setPendingGateObserverForThread,
	waitMistakeLimit,
	waitPlanQuestion,
	waitToolApproval,
	waitToolApprovalDetailed,
	waitUserInput,
} from '../agentInteractionCore';
import type { PendingGateEvent } from '../gateResumeCore';
import { parseAskForm } from '../../../../../../shared/ide/askForm/parse';
import {
	clearAllSessionApprovals,
	clearSessionApprovals,
	hasSessionApproval,
	markApprovalForSession,
} from '../../../core/tools/approvalSessionMemory';

/** 构造已中止的 AbortSignal */
function abortedSignal(): AbortSignal {
	const c = new AbortController();
	c.abort();
	return c.signal;
}

/** 挂起查询：工具审批注册后可见，resolve 后移除 */
describe('waitToolApproval + listPendingInteractionsForThread', () => {
	it('registers pending approval with payload and agentId', () => {
		const emitted: unknown[] = [];
		const promise = waitToolApproval({
			threadId: 't1',
			signal: new AbortController().signal,
			emit: (req) => emitted.push(req),
			toolName: 'run_command',
			command: 'pnpm test',
			agentId: 'agent-1',
		});
		const items = listPendingInteractionsForThread('t1');
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			kind: 'tool_approval',
			threadId: 't1',
			request: { toolName: 'run_command', command: 'pnpm test' },
			agentId: 'agent-1',
		});
		// info resolve 后解锁且从挂起清单移除
		const approvalId = (items[0] as { id: string }).id;
		expect(resolveToolApproval(approvalId, true)).toBe(true);
		expect(listPendingInteractionsForThread('t1')).toHaveLength(0);
		return expect(promise).resolves.toBe(true);
	});

	it('filters by exact thread id', () => {
		waitToolApproval({
			threadId: 'thread-alpha',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'run_command',
		});
		expect(listPendingInteractionsForThread('thread-al')).toHaveLength(0);
		expect(listPendingInteractionsForThread('thread-alpha')).toHaveLength(1);
	});

	it('aborted signal resolves false without registering', () => {
		const promise = waitToolApproval({
			threadId: 't2',
			signal: abortedSignal(),
			emit: () => {},
			toolName: 'write_file',
		});
		expect(listPendingInteractionsForThread('t2')).toHaveLength(0);
		return expect(promise).resolves.toBe(false);
	});

	it('abortInteractionWaitersForThread clears pending and unlocks as denied', async () => {
		const promise = waitToolApproval({
			threadId: 't3',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'edit_file',
		});
		expect(listPendingInteractionsForThread('t3')).toHaveLength(1);
		abortInteractionWaitersForThread('t3');
		expect(listPendingInteractionsForThread('t3')).toHaveLength(0);
		await expect(promise).resolves.toBe(false);
	});

	it('resolveApprovalWaitersForAgent denies pending approvals by agentId', async () => {
		const promise = waitToolApproval({
			threadId: 't4',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'run_command',
			agentId: 'agent-1',
		});
		expect(listPendingInteractionsForThread('t4')).toHaveLength(1);
		// info 命中 agentId：解锁为拒绝且从挂起清单移除
		expect(resolveApprovalWaitersForAgent('agent-1')).toBe(1);
		expect(listPendingInteractionsForThread('t4')).toHaveLength(0);
		await expect(promise).resolves.toBe(false);
		// info 未命中 agentId 与主轮审批（无 agentId）不受影响
		expect(resolveApprovalWaitersForAgent('agent-other')).toBe(0);
	});
});

/** 审批串行化：同线程并发工具审批排队单活门逐个提升（写类工具串行语义） */
describe('waitToolApproval serialization per thread', () => {
	it('queues concurrent approvals and promotes next on resolve', () => {
		const emitted: string[] = [];
		const p1 = waitToolApproval({
			threadId: 'sq1',
			signal: new AbortController().signal,
			emit: (req) => emitted.push(req.approvalId),
			toolName: 'write_file',
			path: 'a.md',
		});
		const p2 = waitToolApproval({
			threadId: 'sq1',
			signal: new AbortController().signal,
			emit: (req) => emitted.push(req.approvalId),
			toolName: 'write_file',
			path: 'b.md',
		});
		// 并发挂起时只有队头成为活门：单事件、单快照记录
		expect(emitted).toHaveLength(1);
		const items = listPendingInteractionsForThread('sq1');
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ request: { path: 'a.md' } });
		// resolve 活门后队头自动提升：第二门 emit 并可见
		expect(resolveToolApproval((items[0] as { id: string }).id, true)).toBe(true);
		expect(emitted).toHaveLength(2);
		const promoted = listPendingInteractionsForThread('sq1');
		expect(promoted).toHaveLength(1);
		expect(promoted[0]).toMatchObject({ request: { path: 'b.md' } });
		expect(resolveToolApproval((promoted[0] as { id: string }).id, true)).toBe(true);
		expect(listPendingInteractionsForThread('sq1')).toHaveLength(0);
		return Promise.all([
			expect(p1).resolves.toBe(true),
			expect(p2).resolves.toBe(true),
		]);
	});

	it('three concurrent approvals settle in queue order with single active gate', async () => {
		const emitted: string[] = [];
		const settled: string[] = [];
		const promises = ['x.md', 'y.md', 'z.md'].map((path) =>
			waitToolApproval({
				threadId: 'sq2',
				signal: new AbortController().signal,
				emit: (req) => emitted.push(req.approvalId),
				toolName: 'write_file',
				path,
			}).then((v) => {
				settled.push(path);
				return v;
			})
		);
		expect(listPendingInteractionsForThread('sq2')).toHaveLength(1);
		// 逐个批准当前活门（每轮恒单门可见）
		for (let round = 0; round < 3; round++) {
			const items = listPendingInteractionsForThread('sq2');
			expect(items).toHaveLength(1);
			resolveToolApproval((items[0] as { id: string }).id, true);
		}
		const results = await Promise.all(promises);
		expect(results).toEqual([true, true, true]);
		expect(emitted).toHaveLength(3);
		expect(settled).toEqual(['x.md', 'y.md', 'z.md']);
	});

	it('abort clears queue: queued approval resolves denied and never emits', async () => {
		const emitted: string[] = [];
		const controller = new AbortController();
		const p1 = waitToolApproval({
			threadId: 'sq3',
			signal: controller.signal,
			emit: (req) => emitted.push(req.approvalId),
			toolName: 'write_file',
			path: 'a.md',
		});
		const p2 = waitToolApproval({
			threadId: 'sq3',
			signal: controller.signal,
			emit: (req) => emitted.push(req.approvalId),
			toolName: 'write_file',
			path: 'b.md',
		});
		controller.abort();
		await expect(p1).resolves.toBe(false);
		await expect(p2).resolves.toBe(false);
		expect(emitted).toHaveLength(1);
		expect(listPendingInteractionsForThread('sq3')).toHaveLength(0);
	});

	it('different threads gate independently', () => {
		const emittedB: string[] = [];
		waitToolApproval({
			threadId: 'sq4a',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'write_file',
			path: 'a.md',
		});
		const pB = waitToolApproval({
			threadId: 'sq4b',
			signal: new AbortController().signal,
			emit: (req) => emittedB.push(req.approvalId),
			toolName: 'write_file',
			path: 'b.md',
		});
		// thread B 不受 thread A 活门影响：立即成为活门
		expect(emittedB).toHaveLength(1);
		const items = listPendingInteractionsForThread('sq4b');
		expect(items).toHaveLength(1);
		expect(resolveToolApproval((items[0] as { id: string }).id, true)).toBe(true);
		return expect(pB).resolves.toBe(true);
	});
});

/** 其余三类门：注册/查询/resolve 语义 */
describe('user_input / plan_question / mistake_limit pending snapshot', () => {
	it('user_input registers full request payload', () => {
		const html =
			'<form><p>选一个</p><label><input type="radio" name="q1" value="A"> A</label><label><input type="radio" name="q1" value="B"> B</label></form>';
		const promise = waitUserInput({
			threadId: 't5',
			signal: new AbortController().signal,
			emit: () => {},
			html,
			form: parseAskForm(html),
			agentId: 'agent-9',
			agentTitle: 'Expert',
		});
		const items = listPendingInteractionsForThread('t5');
		expect(items[0]?.kind).toBe('user_input');
		if (items[0]?.kind === 'user_input') {
			expect(items[0].request.agentId).toBe('agent-9');
			expect(items[0].request.form.fields).toHaveLength(1);
			expect(resolveUserInput(items[0].id, { data: { q1: 'A' } })).toBe('resolved');
		}
		expect(listPendingInteractionsForThread('t5')).toHaveLength(0);
		return expect(promise).resolves.toEqual({ data: { q1: 'A' } });
	});

	it('user_input 校验失败返回 invalid 且保留等待器，未命中返回 not-pending', async () => {
		const html =
			'<form><p>选一个</p><label><input type="radio" name="q1" value="A" required> A</label><label><input type="radio" name="q1" value="B"> B</label></form>';
		const promise = waitUserInput({
			threadId: 't5-invalid',
			signal: new AbortController().signal,
			emit: () => {},
			html,
			form: parseAskForm(html),
		});
		const items = listPendingInteractionsForThread('t5-invalid');
		expect(items).toHaveLength(1);
		const id = (items[0] as { id: string }).id;
		expect(resolveUserInput(id, { data: {} })).toBe('invalid');
		// info 校验失败不消费等待器：仍可修正后重提
		expect(listPendingInteractionsForThread('t5-invalid')).toHaveLength(1);
		expect(resolveUserInput(id, { data: { q1: 'A' } })).toBe('resolved');
		await expect(promise).resolves.toEqual({ data: { q1: 'A' } });
		expect(resolveUserInput(id, { data: { q1: 'A' } })).toBe('not-pending');
	});

	it('plan_question registers question payload', () => {
		const promise = waitPlanQuestion({
			threadId: 't6',
			signal: new AbortController().signal,
			emit: () => {},
			question: { text: '继续吗', options: [{ id: 'y', label: '是' }, { id: 'n', label: '否' }] },
		});
		const items = listPendingInteractionsForThread('t6');
		expect(items[0]?.kind).toBe('plan_question');
		if (items[0]?.kind === 'plan_question') {
			expect(items[0].request.question.text).toBe('继续吗');
			expect(resolvePlanQuestion(items[0].id, '是', false)).toBe(true);
		}
		expect(listPendingInteractionsForThread('t6')).toHaveLength(0);
		return expect(promise).resolves.toEqual({ answerText: '是', skipped: false });
	});

	it('mistake_limit registers recovery payload', () => {
		const p1 = waitMistakeLimit({
			threadId: 't7',
			signal: new AbortController().signal,
			emit: () => {},
			consecutiveFailures: 5,
			threshold: 5,
		});
		const items = listPendingInteractionsForThread('t7');
		expect(items[0]?.kind).toBe('mistake_limit');
		if (items[0]?.kind === 'mistake_limit') {
			expect(items[0].request).toEqual({
				recoveryId: items[0].id,
				consecutiveFailures: 5,
				threshold: 5,
			});
			expect(resolveMistakeLimit(items[0].id, 'continue', '')).toBe(true);
		}
		expect(listPendingInteractionsForThread('t7')).toHaveLength(0);
		return expect(p1).resolves.toEqual({ action: 'continue' });
	});
});

/** 门观察者注入：挂起/移除事件回调（SP-1 持久化联动数据源） */
describe('pending gate observer events', () => {
	/** 收集事件的观察者句柄 */
	function collector(threadId: string) {
		const events: PendingGateEvent[] = [];
		setPendingGateObserverForThread(threadId, (evt) => events.push(evt));
		return events;
	}

	it('tool_approval 挂起收 add、resolve 收 remove（含 agentId 与请求载荷）', () => {
		const events = collector('ot1');
		const promise = waitToolApproval({
			threadId: 'ot1',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'run_command',
			command: 'pnpm test',
			agentId: 'agent-x',
		});
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({
			action: 'add',
			kind: 'tool_approval',
			threadId: 'ot1',
			agentId: 'agent-x',
			request: { toolName: 'run_command', command: 'pnpm test' },
		});
		const id = (events[0] as { id: string }).id;
		resolveToolApproval(id, true);
		expect(events).toHaveLength(2);
		expect(events[1]).toMatchObject({ action: 'remove', kind: 'tool_approval', id, threadId: 'ot1' });
		return expect(promise).resolves.toBe(true);
	});

	it('user_input 挂起收 add、resolveUserInput 收 remove', () => {
		const events = collector('ot2');
		const html =
			'<form><p>选一个</p><label><input type="radio" name="q1" value="A"> A</label><label><input type="radio" name="q1" value="B"> B</label></form>';
		const promise = waitUserInput({
			threadId: 'ot2',
			signal: new AbortController().signal,
			emit: () => {},
			html,
			form: parseAskForm(html),
		});
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({ action: 'add', kind: 'user_input', threadId: 'ot2' });
		const id = (events[0] as { id: string }).id;
		resolveUserInput(id, { data: { q1: 'A' } });
		expect(events[1]).toMatchObject({ action: 'remove', kind: 'user_input', id });
		return expect(promise).resolves.toEqual({ data: { q1: 'A' } });
	});

	it('plan_question 挂起收 add、resolvePlanQuestion 收 remove', () => {
		const events = collector('ot3');
		const promise = waitPlanQuestion({
			threadId: 'ot3',
			signal: new AbortController().signal,
			emit: () => {},
			question: { text: '继续吗', options: [{ id: 'y', label: '是' }, { id: 'n', label: '否' }] },
		});
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({ action: 'add', kind: 'plan_question', threadId: 'ot3' });
		const id = (events[0] as { id: string }).id;
		resolvePlanQuestion(id, '是', false);
		expect(events[1]).toMatchObject({ action: 'remove', kind: 'plan_question', id });
		return expect(promise).resolves.toEqual({ answerText: '是', skipped: false });
	});

	it('mistake_limit 挂起收 add、resolveMistakeLimit 收 remove', () => {
		const events = collector('ot4');
		const promise = waitMistakeLimit({
			threadId: 'ot4',
			signal: new AbortController().signal,
			emit: () => {},
			consecutiveFailures: 3,
			threshold: 3,
		});
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({ action: 'add', kind: 'mistake_limit', threadId: 'ot4' });
		const id = (events[0] as { id: string }).id;
		resolveMistakeLimit(id, 'stop', '');
		expect(events[1]).toMatchObject({ action: 'remove', kind: 'mistake_limit', id });
		return expect(promise).resolves.toEqual({ action: 'stop' });
	});

	it('abortInteractionWaitersForThread 对全部挂起门发 remove', () => {
		const events = collector('ot5');
		waitToolApproval({
			threadId: 'ot5',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'run_command',
		});
		waitPlanQuestion({
			threadId: 'ot5',
			signal: new AbortController().signal,
			emit: () => {},
			question: { text: 'q', options: [{ id: 'y', label: '是' }, { id: 'n', label: '否' }] },
		});
		expect(events).toHaveLength(2);
		abortInteractionWaitersForThread('ot5');
		expect(events).toHaveLength(4);
		expect(events.filter((e) => e.action === 'remove')).toHaveLength(2);
	});

	it('signal abort 后发 remove（onAbort 路径）', () => {
		const events = collector('ot6');
		const controller = new AbortController();
		waitToolApproval({
			threadId: 'ot6',
			signal: controller.signal,
			emit: () => {},
			toolName: 'write_file',
		});
		expect(events).toHaveLength(1);
		controller.abort();
		expect(events).toHaveLength(2);
		expect(events[1]).toMatchObject({ action: 'remove', kind: 'tool_approval' });
	});

	it('未注册线程的门不触发观察者；注销后停止接收', () => {
		const events = collector('ot7');
		waitToolApproval({
			threadId: 'other-thread',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'run_command',
		});
		expect(events).toHaveLength(0);
		setPendingGateObserverForThread('ot7', null);
		waitToolApproval({
			threadId: 'ot7',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'run_command',
		});
		expect(events).toHaveLength(0);
	});
});

/** 门决策超时窗口：无人应答按各门中止默认结算，防整轮挂死（TDD 用例） */
describe('gate decision timeout', () => {
	afterEach(() => {
		jest.useRealTimers();
	});

	it('mistake_limit 超时后按 stop 默认结算并移除等待器', async () => {
		jest.useFakeTimers();
		const promise = waitMistakeLimit({
			threadId: 'dto1',
			signal: new AbortController().signal,
			emit: () => {},
			consecutiveFailures: 3,
			threshold: 3,
			decisionTimeoutMs: 1000,
		});
		expect(listPendingInteractionsForThread('dto1')).toHaveLength(1);
		jest.advanceTimersByTime(1000);
		await expect(promise).resolves.toEqual({
			action: 'stop',
			message: '等待用户决策超时，已自动停止本轮。',
		});
		expect(listPendingInteractionsForThread('dto1')).toHaveLength(0);
	});

	it('mistake_limit 超时向门观察者发射 remove 事件', async () => {
		jest.useFakeTimers();
		const events: PendingGateEvent[] = [];
		setPendingGateObserverForThread('dto2', (evt) => events.push(evt));
		void waitMistakeLimit({
			threadId: 'dto2',
			signal: new AbortController().signal,
			emit: () => {},
			consecutiveFailures: 2,
			threshold: 2,
			decisionTimeoutMs: 1000,
		});
		expect(events).toHaveLength(1);
		jest.advanceTimersByTime(1000);
		expect(events).toHaveLength(2);
		expect(events[1]).toMatchObject({
			action: 'remove',
			kind: 'mistake_limit',
			threadId: 'dto2',
		});
	});

	it('mistake_limit 正常 resolve 后晚到超时不再触发（防双结算）', async () => {
		jest.useFakeTimers();
		const events: PendingGateEvent[] = [];
		setPendingGateObserverForThread('dto3', (evt) => events.push(evt));
		const promise = waitMistakeLimit({
			threadId: 'dto3',
			signal: new AbortController().signal,
			emit: () => {},
			consecutiveFailures: 3,
			threshold: 3,
			decisionTimeoutMs: 1000,
		});
		const items = listPendingInteractionsForThread('dto3');
		expect(
			resolveMistakeLimit((items[0] as { id: string }).id, 'continue', ''),
		).toBe(true);
		await expect(promise).resolves.toEqual({ action: 'continue' });
		// 推进越过超时窗口：等待器不复活、无重复 remove 事件
		jest.advanceTimersByTime(2000);
		expect(listPendingInteractionsForThread('dto3')).toHaveLength(0);
		expect(events.filter((e) => e.action === 'remove')).toHaveLength(1);
	});

	it('tool_approval 超时按拒绝默认结算并提升队头', async () => {
		jest.useFakeTimers();
		const events: PendingGateEvent[] = [];
		setPendingGateObserverForThread('dto4', (evt) => events.push(evt));
		const emitted: string[] = [];
		const p1 = waitToolApproval({
			threadId: 'dto4',
			signal: new AbortController().signal,
			emit: (req) => emitted.push(req.approvalId),
			toolName: 'write_file',
			path: 'a.md',
			decisionTimeoutMs: 1000,
		});
		const p2 = waitToolApproval({
			threadId: 'dto4',
			signal: new AbortController().signal,
			emit: (req) => emitted.push(req.approvalId),
			toolName: 'write_file',
			path: 'b.md',
			decisionTimeoutMs: 1000,
		});
		// 队头超时：拒绝结算且提升第二门（各自独立决策窗口）
		jest.advanceTimersByTime(1000);
		await expect(p1).resolves.toBe(false);
		expect(emitted).toHaveLength(2);
		expect(listPendingInteractionsForThread('dto4')).toHaveLength(1);
		expect(events[1]).toMatchObject({
			action: 'remove',
			kind: 'tool_approval',
		});
		jest.advanceTimersByTime(1000);
		await expect(p2).resolves.toBe(false);
		expect(listPendingInteractionsForThread('dto4')).toHaveLength(0);
	});

	it('user_input 超时按预选值提交并移除等待器', async () => {
		jest.useFakeTimers();
		const events: PendingGateEvent[] = [];
		setPendingGateObserverForThread('dto5', (evt) => events.push(evt));
		const html =
			'<form><p>选一个</p><label><input type="radio" name="q1" value="A" checked> A</label><label><input type="radio" name="q1" value="B"> B</label></form>';
		const promise = waitUserInput({
			threadId: 'dto5',
			signal: new AbortController().signal,
			emit: () => {},
			html,
			form: parseAskForm(html),
			decisionTimeoutMs: 1000,
		});
		jest.advanceTimersByTime(1000);
		await expect(promise).resolves.toEqual({ data: { q1: 'A' }, timedOut: true });
		expect(listPendingInteractionsForThread('dto5')).toHaveLength(0);
		expect(events[1]).toMatchObject({ action: 'remove', kind: 'user_input' });
	});

	it('plan_question 超时按跳过默认结算并移除等待器', async () => {
		jest.useFakeTimers();
		const events: PendingGateEvent[] = [];
		setPendingGateObserverForThread('dto6', (evt) => events.push(evt));
		const promise = waitPlanQuestion({
			threadId: 'dto6',
			signal: new AbortController().signal,
			emit: () => {},
			question: { text: '继续吗', options: [{ id: 'y', label: '是' }, { id: 'n', label: '否' }] },
			decisionTimeoutMs: 1000,
		});
		jest.advanceTimersByTime(1000);
		await expect(promise).resolves.toEqual({ answerText: '', skipped: true });
		expect(listPendingInteractionsForThread('dto6')).toHaveLength(0);
		expect(events[1]).toMatchObject({ action: 'remove', kind: 'plan_question' });
	});
});

/** 详细审批等待结果：终态、耗时与各路径映射 */
describe('waitToolApprovalDetailed', () => {
	it('通过路径返回 approved 终态与耗时', async () => {
		const items: string[] = [];
		const promise = waitToolApprovalDetailed({
			threadId: 'wd1',
			signal: new AbortController().signal,
			emit: (req) => items.push(req.approvalId),
			toolName: 'run_command',
		});
		expect(resolveToolApproval(items[0], true)).toBe(true);
		const result = await promise;
		expect(result.approved).toBe(true);
		expect(result.outcome).toBe('approved');
		expect(result.waitedMs).toBeGreaterThanOrEqual(0);
	});

	it('拒绝路径返回 denied 终态', async () => {
		const items: string[] = [];
		const promise = waitToolApprovalDetailed({
			threadId: 'wd2',
			signal: new AbortController().signal,
			emit: (req) => items.push(req.approvalId),
			toolName: 'run_command',
		});
		expect(resolveToolApproval(items[0], false)).toBe(true);
		await expect(promise).resolves.toMatchObject({ approved: false, outcome: 'denied' });
	});

	it('决策超时返回 timeout 终态并记录耗时', async () => {
		jest.useFakeTimers();
		const promise = waitToolApprovalDetailed({
			threadId: 'wd3',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'run_command',
			decisionTimeoutMs: 1000,
		});
		jest.advanceTimersByTime(1000);
		const result = await promise;
		expect(result).toMatchObject({ approved: false, outcome: 'timeout', waitedMs: 1000 });
		jest.useRealTimers();
	});

	it('中止路径返回 cancelled 终态（已中止信号直接结算）', async () => {
		await expect(
			waitToolApprovalDetailed({
				threadId: 'wd4',
				signal: abortedSignal(),
				emit: () => {},
				toolName: 'run_command',
			}),
		).resolves.toEqual({ approved: false, outcome: 'cancelled', waitedMs: 0 });

		const controller = new AbortController();
		const promise = waitToolApprovalDetailed({
			threadId: 'wd5',
			signal: controller.signal,
			emit: () => {},
			toolName: 'run_command',
		});
		controller.abort();
		await expect(promise).resolves.toMatchObject({ approved: false, outcome: 'cancelled' });
	});

	it('排队审批随轮次中止返回 cancelled 终态', async () => {
		const controller = new AbortController();
		const first = waitToolApprovalDetailed({
			threadId: 'wd6',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'run_command',
		});
		const second = waitToolApprovalDetailed({
			threadId: 'wd6',
			signal: controller.signal,
			emit: () => {},
			toolName: 'run_command',
		});
		controller.abort();
		await expect(second).resolves.toMatchObject({ approved: false, outcome: 'cancelled' });
		const items = listPendingInteractionsForThread('wd6');
		expect(resolveToolApproval((items[0] as { id: string }).id, true)).toBe(true);
		await expect(first).resolves.toMatchObject({ approved: true, outcome: 'approved' });
	});

	it('会话记忆命中返回 session-memory 终态且等待耗时为 0', async () => {
		clearAllSessionApprovals();
		markApprovalForSession('wd7', 'run_command', { command: 'pnpm test' });
		const result = await waitToolApprovalDetailed({
			threadId: 'wd7',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'run_command',
			command: 'pnpm test',
		});
		expect(result).toEqual({ approved: true, outcome: 'session-memory', waitedMs: 0 });
	});
});

/** approve-for-session 数据面：会话范围决策记忆命中后免审批，会话结束记忆失效 */
describe('waitToolApproval session scope memory', () => {
	beforeEach(() => {
		clearAllSessionApprovals();
	});

	afterEach(() => {
		clearAllSessionApprovals();
	});

	it('scope=session 决策记录记忆键，同会话同类调用免审批直接放行', async () => {
		const emittedFirst: unknown[] = [];
		const first = waitToolApproval({
			threadId: 'sm1',
			signal: new AbortController().signal,
			emit: (req) => emittedFirst.push(req),
			toolName: 'run_command',
			command: 'pnpm test',
		});
		const items = listPendingInteractionsForThread('sm1');
		expect(items).toHaveLength(1);
		expect(resolveToolApproval((items[0] as { id: string }).id, true, 'session')).toBe(true);
		await expect(first).resolves.toBe(true);
		// info 同会话同类调用（同工具同参数模式）：记忆命中免审批，不 emit 不进快照
		const emittedSecond: unknown[] = [];
		const second = waitToolApproval({
			threadId: 'sm1',
			signal: new AbortController().signal,
			emit: (req) => emittedSecond.push(req),
			toolName: 'run_command',
			command: 'pnpm test',
		});
		await expect(second).resolves.toBe(true);
		expect(emittedSecond).toHaveLength(0);
		expect(listPendingInteractionsForThread('sm1')).toHaveLength(0);
		// info 首次审批卡正常下发过（回归对照）
		expect(emittedFirst).toHaveLength(1);
	});

	it('异参数与跨会话不命中，仍走审批卡', async () => {
		markApprovalForSession('sm2', 'run_command', { command: 'pnpm test' });
		const emittedOtherArgs: unknown[] = [];
		const otherArgs = waitToolApproval({
			threadId: 'sm2',
			signal: new AbortController().signal,
			emit: (req) => emittedOtherArgs.push(req),
			toolName: 'run_command',
			command: 'pnpm build',
		});
		expect(listPendingInteractionsForThread('sm2')).toHaveLength(1);
		const otherThreadId = (listPendingInteractionsForThread('sm2')[0] as { id: string }).id;
		expect(resolveToolApproval(otherThreadId, false)).toBe(true);
		await expect(otherArgs).resolves.toBe(false);
		expect(emittedOtherArgs).toHaveLength(1);
		// info 跨会话不命中
		const crossThread = waitToolApproval({
			threadId: 'sm3',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'run_command',
			command: 'pnpm test',
		});
		expect(listPendingInteractionsForThread('sm3')).toHaveLength(1);
		const crossId = (listPendingInteractionsForThread('sm3')[0] as { id: string }).id;
		expect(resolveToolApproval(crossId, false)).toBe(true);
		await expect(crossThread).resolves.toBe(false);
	});

	it('once 决策不记录记忆键，同会话同类调用再次挂卡', async () => {
		const first = waitToolApproval({
			threadId: 'sm4',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'write_file',
			path: 'a.md',
		});
		const items = listPendingInteractionsForThread('sm4');
		expect(resolveToolApproval((items[0] as { id: string }).id, true)).toBe(true);
		await expect(first).resolves.toBe(true);
		const second = waitToolApproval({
			threadId: 'sm4',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'write_file',
			path: 'a.md',
		});
		expect(listPendingInteractionsForThread('sm4')).toHaveLength(1);
		const secondId = (listPendingInteractionsForThread('sm4')[0] as { id: string }).id;
		expect(resolveToolApproval(secondId, false)).toBe(true);
		await expect(second).resolves.toBe(false);
	});

	it('会话结束记忆失效（clearSessionApprovals）', async () => {
		markApprovalForSession('sm5', 'run_command', { command: 'pnpm test' });
		expect(hasSessionApproval('sm5', 'run_command', { command: 'pnpm test' })).toBe(true);
		clearSessionApprovals('sm5');
		const after = waitToolApproval({
			threadId: 'sm5',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'run_command',
			command: 'pnpm test',
		});
		expect(listPendingInteractionsForThread('sm5')).toHaveLength(1);
		const afterId = (listPendingInteractionsForThread('sm5')[0] as { id: string }).id;
		expect(resolveToolApproval(afterId, false)).toBe(true);
		await expect(after).resolves.toBe(false);
	});
});
