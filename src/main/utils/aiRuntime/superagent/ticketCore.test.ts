// info 阶段判定八个分支全覆盖：首匹配即胜、纯函数无 I/O

import {
  canRetry,
  isPersonStage,
  latestAssignment,
  liveTicket,
  ticketStage,
  waitsForPerson,
  type Assignment,
  type Ticket,
} from './ticketCore';

/** 组装工单 */
const ticketOf = (overrides: Partial<Ticket> = {}): Ticket => ({
	id: 'T-1',
	title: '修正登录按钮右边距',
	decisionId: 'D-1',
	mandate: {
		strength: 'explicit',
		policyVersion: 'pv-1',
		basis: { via: 'addressed' },
		actor: { source: 'github', id: 'alice' },
		scope: '登录页',
	},
	assignments: [],
	inputs: [],
	undelivered: [],
	origin: { triggerId: 'trg-1', triggerIds: ['trg-1'] },
	createdAt: '2026-11-29T10:00:00Z',
	updatedAt: '2026-11-29T10:00:00Z',
	...overrides,
});

/** 组装派工 */
const assignmentOf = (overrides: Partial<Assignment> = {}): Assignment => ({
	id: 'A-1',
	state: 'running',
	createdAt: '2026-11-29T10:00:00Z',
	...overrides,
});

describe('阶段判定八个分支', () => {
	it('1. 已结束 → ended（优先级最高）', () => {
		const ticket = ticketOf({
			ended: { at: '2026-11-29T11:00:00Z', by: 'human', outcome: 'stopped' },
			// info 即便同时有 delivery / attention，ended 仍胜出
			delivery: { error: 'boom', at: '2026-11-29T10:30:00Z' },
			attention: { id: 'Q-1', question: '要改哪一页？' },
		});
		expect(ticketStage(ticket)).toEqual({ stage: 'ended' });
	});

	it('2. 投递失败 → person/delivery', () => {
		const ticket = ticketOf({
			delivery: { error: 'network', at: '2026-11-29T10:30:00Z' },
			attention: { id: 'Q-1', question: '要改哪一页？' },
		});
		expect(ticketStage(ticket)).toEqual({ stage: 'person', action: 'delivery' });
	});

	it('3. 等待人回答 → person/answer', () => {
		const ticket = ticketOf({ attention: { id: 'Q-1', question: '要改哪一页？' } });
		expect(ticketStage(ticket)).toEqual({ stage: 'person', action: 'answer' });
	});

	it('4. 最新报告 ready → person/review', () => {
		const ticket = ticketOf({
			assignments: [
				assignmentOf({
					state: 'running',
					report: { state: 'ready', summary: '改好了', at: '2026-11-29T10:40:00Z' },
				}),
			],
		});
		expect(ticketStage(ticket)).toEqual({ stage: 'person', action: 'review' });
	});

	it('5. 报告 blocked 且此后无人发消息 → person/blocked', () => {
		const ticket = ticketOf({
			assignments: [
				assignmentOf({
					state: 'running',
					report: { state: 'blocked', summary: '缺设计稿', at: '2026-11-29T10:40:00Z' },
				}),
			],
		});
		expect(ticketStage(ticket)).toEqual({ stage: 'person', action: 'blocked' });
	});

	it('5b. 报告 failed 且此后无人发消息 → person/failed', () => {
		const ticket = ticketOf({
			assignments: [
				assignmentOf({
					state: 'running',
					report: { state: 'failed', summary: '构建失败', at: '2026-11-29T10:40:00Z' },
				}),
			],
		});
		expect(ticketStage(ticket)).toEqual({ stage: 'person', action: 'failed' });
	});

	it('5c. 报告 blocked 但人已回消息 → 回到 working（不再显示 blocked）', () => {
		const ticket = ticketOf({
			assignments: [
				assignmentOf({
					state: 'running',
					report: { state: 'blocked', summary: '缺设计稿', at: '2026-11-29T10:40:00Z' },
				}),
			],
			inputs: [
				{
					id: 'I-1',
					kind: 'trigger',
					triggerId: 'trg-2',
					at: '2026-11-29T10:50:00Z',
					human: true,
				},
			],
		});
		expect(ticketStage(ticket)).toEqual({ stage: 'working' });
	});

	it('6. 无派工 → working/queued', () => {
		expect(ticketStage(ticketOf())).toEqual({ stage: 'working', action: 'queued' });
	});

	it('6b. 派工 pending → working/queued', () => {
		const ticket = ticketOf({ assignments: [assignmentOf({ state: 'pending' })] });
		expect(ticketStage(ticket)).toEqual({ stage: 'working', action: 'queued' });
	});

	it('7. 报告 waiting → idle', () => {
		const ticket = ticketOf({
			assignments: [
				assignmentOf({
					state: 'running',
					report: { state: 'waiting', summary: '等下一个触发', at: '2026-11-29T10:40:00Z' },
				}),
			],
		});
		expect(ticketStage(ticket)).toEqual({ stage: 'idle' });
	});

	it('7b. 派工已结束 → idle', () => {
		const ticket = ticketOf({ assignments: [assignmentOf({ state: 'ended', endedAt: '2026-11-29T10:40:00Z' })] });
		expect(ticketStage(ticket)).toEqual({ stage: 'idle' });
	});

	it('8. 其余（running 且报告 progress）→ working', () => {
		const ticket = ticketOf({
			assignments: [
				assignmentOf({
					state: 'running',
					report: { state: 'progress', summary: '正在改', at: '2026-11-29T10:40:00Z' },
				}),
			],
		});
		expect(ticketStage(ticket)).toEqual({ stage: 'working' });
	});

	it('8b. running 且无报告 → working', () => {
		const ticket = ticketOf({ assignments: [assignmentOf({ state: 'running' })] });
		expect(ticketStage(ticket)).toEqual({ stage: 'working' });
	});
});

describe('重试资格', () => {
	it('等人（blocked 后无新消息）可重试', () => {
		const ticket = ticketOf({
			assignments: [
				assignmentOf({
					state: 'running',
					report: { state: 'blocked', summary: 'x', at: '2026-11-29T10:40:00Z' },
				}),
			],
		});
		expect(canRetry(ticket)).toBe(true);
	});

	it('投递失败可重试', () => {
		const ticket = ticketOf({ delivery: { error: 'network', at: '2026-11-29T10:30:00Z' } });
		expect(canRetry(ticket)).toBe(true);
	});

	it('正在推进不可重试', () => {
		const ticket = ticketOf({
			assignments: [
				assignmentOf({
					state: 'running',
					report: { state: 'progress', summary: 'x', at: '2026-11-29T10:40:00Z' },
				}),
			],
		});
		expect(canRetry(ticket)).toBe(false);
	});

	it('已结束不可重试（即便有投递失败）', () => {
		const ticket = ticketOf({
			ended: { at: '2026-11-29T11:00:00Z', by: 'human', outcome: 'stopped' },
			delivery: { error: 'network', at: '2026-11-29T10:30:00Z' },
		});
		expect(canRetry(ticket)).toBe(false);
	});
});

describe('辅助判定', () => {
	it('waitsForPerson：非 blocked/failed 一律 false', () => {
		expect(waitsForPerson(ticketOf())).toBe(false);
		expect(
			waitsForPerson(
				ticketOf({
					assignments: [
						assignmentOf({ report: { state: 'ready', summary: 'x', at: '2026-11-29T10:40:00Z' } }),
					],
				}),
			),
		).toBe(false);
	});

	it('waitsForPerson：仅上下文消息不算解除等待', () => {
		const ticket = ticketOf({
			assignments: [
				assignmentOf({
					state: 'running',
					report: { state: 'blocked', summary: 'x', at: '2026-11-29T10:40:00Z' },
				}),
			],
			inputs: [
				{
					id: 'I-1',
					kind: 'trigger',
					triggerId: 'trg-2',
					at: '2026-11-29T10:50:00Z',
					human: true,
					context: true,
				},
			],
		});
		expect(waitsForPerson(ticket)).toBe(true);
	});

	it('latestAssignment 取最后一个派工', () => {
		const first = assignmentOf({ id: 'A-1' });
		const second = assignmentOf({ id: 'A-2' });
		expect(latestAssignment(ticketOf({ assignments: [first, second] }))?.id).toBe('A-2');
		expect(latestAssignment(ticketOf())).toBeUndefined();
	});

	it('liveTicket 与 isPersonStage', () => {
		expect(liveTicket(ticketOf())).toBe(true);
		expect(liveTicket(ticketOf({ ended: { at: 'x', by: 'human', outcome: 'stopped' } }))).toBe(false);
		expect(isPersonStage({ stage: 'person', action: 'review' })).toBe(true);
		expect(isPersonStage({ stage: 'working' })).toBe(false);
	});

	it('阶段判定是纯函数：同一输入多次调用结果一致且不改原对象', () => {
		const ticket = ticketOf({
			assignments: [assignmentOf({ report: { state: 'ready', summary: 'x', at: '2026-11-29T10:40:00Z' } })],
		});
		const snapshot = JSON.stringify(ticket);
		const first = ticketStage(ticket);
		const second = ticketStage(ticket);
		expect(first).toEqual(second);
		expect(JSON.stringify(ticket)).toBe(snapshot);
	});
});
