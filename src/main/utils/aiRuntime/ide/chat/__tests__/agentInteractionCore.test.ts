import {
	abortInteractionWaitersForThread,
	listPendingInteractionsForThread,
	resolveMistakeLimit,
	resolvePlanQuestion,
	resolveToolApproval,
	resolveUserInput,
	waitMistakeLimit,
	waitPlanQuestion,
	waitToolApproval,
	waitUserInput,
} from '../agentInteractionCore';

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

	it('timeout clears pending entry', async () => {
		jest.useFakeTimers();
		const promise = waitToolApproval({
			threadId: 't4',
			signal: new AbortController().signal,
			emit: () => {},
			toolName: 'run_command',
			options: { timeoutMs: 50 },
		});
		const p = promise.then((v) => {
			expect(listPendingInteractionsForThread('t4')).toHaveLength(0);
			return v;
		});
		await jest.advanceTimersByTimeAsync(60);
		await expect(p).resolves.toBe(false);
		jest.useRealTimers();
	});
});

/** 其余三类门：注册/查询/resolve 语义 */
describe('user_input / plan_question / mistake_limit pending snapshot', () => {
	it('user_input registers full request payload', () => {
		const promise = waitUserInput({
			threadId: 't5',
			signal: new AbortController().signal,
			emit: () => {},
			questions: [
				{ id: 'q1', header: 'H', question: '选一个', options: [{ label: 'A', description: '' }, { label: 'B', description: '' }] },
			],
			agentId: 'agent-9',
			agentTitle: 'Expert',
		});
		const items = listPendingInteractionsForThread('t5');
		expect(items[0]?.kind).toBe('user_input');
		if (items[0]?.kind === 'user_input') {
			expect(items[0].request.agentId).toBe('agent-9');
			expect(items[0].request.questions).toHaveLength(1);
			expect(resolveUserInput(items[0].id, { q1: 'A' })).toBe(true);
		}
		expect(listPendingInteractionsForThread('t5')).toHaveLength(0);
		return expect(promise).resolves.toBe(JSON.stringify({ answers: { q1: 'A' } }, null, 2));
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
