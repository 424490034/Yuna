// info 工单生命周期单测：accept 原子建单、输入幂等、重试资格、stop/恢复语义

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import { openSubscriptionRegistry, type SubscriptionRegistry } from './subscriptionRegistry';
import {
  addTicketInput,
  createTicket,
  endTicket,
  resumeTicket,
  retryTicket,
  runningAssignment,
  stopTicket,
} from './ticketEngine';
import { ticketStage, type Assignment, type Ticket } from './ticketCore';
import type { Evaluation } from './evalCore';

/** 组装评估 */
const evalOf = (): Evaluation => ({
	id: 'eval-1',
	threadKey: 'github:pr:acme/web:238',
	triggerIds: ['trg-1', 'trg-2'],
	primaryTriggerId: 'trg-1',
	strength: 'explicit',
	actor: { source: 'github', id: 'alice' },
	basis: { source: 'github', via: 'addressed' },
	policyVersion: 'pv-1',
	startedAt: '2026-11-29T10:00:00Z',
	deadline: '2026-11-29T10:02:00Z',
});

describe('工单生命周期', () => {
	let stateDir: string;
	let store: SuperAgentStore;
	let registry: SubscriptionRegistry;

	beforeEach(() => {
		stateDir = mkdtempSync(join(tmpdir(), 'sa-ticket-'));
		store = openSuperAgentStore(stateDir);
		registry = openSubscriptionRegistry(store);
	});

	afterEach(() => {
		store.close();
		rmSync(stateDir, { recursive: true, force: true });
	});

	/** 建一张工单 */
	const acceptOf = (): Ticket =>
		createTicket(store.domain, registry, {
			evaluation: evalOf(),
			title: '修正登录按钮右边距',
			scope: '登录页提交按钮',
			rules: ['visual'],
			threadKey: 'github:pr:acme/web:238',
			policyVersion: 'pv-1',
			now: '2026-11-29T10:00:00Z',
		}).ticket;

	it('accept 建单：工单 + 首个 pending 派工 + 自有订阅', () => {
		const ticket = acceptOf();
		expect(ticket.title).toBe('修正登录按钮右边距');
		expect(ticket.mandate.strength).toBe('explicit');
		expect(ticket.mandate.actor).toEqual({ source: 'github', id: 'alice' });
		expect(ticket.assignments).toHaveLength(1);
		expect(ticket.assignments[0].state).toBe('pending');
		expect(ticketStage(ticket)).toEqual({ stage: 'working', action: 'queued' });
		// info 工单跟随发起它的 Thread，且为自有订阅
		const subs = registry.followsOf(ticket.id);
		expect(subs).toHaveLength(1);
		expect(subs[0].threadKey).toBe('github:pr:acme/web:238');
		expect(subs[0].own).toBe(true);
	});

	it('建单落库后可读回（重启不丢）', () => {
		const ticket = acceptOf();
		expect(store.domain.getTicket(ticket.id)?.title).toBe('修正登录按钮右边距');
		expect(store.domain.listOpenTickets().map((item) => item.id)).toEqual([ticket.id]);
	});

	it('同一 Trigger 只投递一次输入', () => {
		let ticket = acceptOf();
		ticket = addTicketInput(store.domain, ticket, 'trg-1', '2026-11-29T10:05:00Z', false);
		ticket = addTicketInput(store.domain, ticket, 'trg-1', '2026-11-29T10:06:00Z', false);
		expect(ticket.inputs).toHaveLength(1);
		expect(ticket.undelivered).toHaveLength(1);
	});

	it('上下文输入带 context 标记', () => {
		const ticket = addTicketInput(store.domain, acceptOf(), 'trg-9', '2026-11-29T10:05:00Z', true);
		const input = ticket.inputs[0];
		expect(input.kind).toBe('trigger');
		expect(input.kind === 'trigger' && input.context).toBe(true);
	});

	it('重试资格：blocked 后无新消息可重试，重试新增 pending 派工并清除投递失败', () => {
		const ticket = acceptOf();
		const blockedTicket: Ticket = {
			...ticket,
			delivery: { error: 'network', at: '2026-11-29T10:05:00Z' },
			assignments: [
				{
					...ticket.assignments[0],
					state: 'running',
					report: { state: 'blocked', summary: '缺设计稿', at: '2026-11-29T10:04:00Z' },
				},
			],
		};
		store.domain.upsertTicket(blockedTicket);

		const assignment = retryTicket(store.domain, blockedTicket, '2026-11-29T10:06:00Z');
		expect(assignment?.state).toBe('pending');
		const reloaded = store.domain.getTicket(ticket.id);
		expect(reloaded?.assignments).toHaveLength(2);
		expect(reloaded?.delivery).toBeUndefined();
	});

	it('不可重试的工单返回 undefined', () => {
		const ticket = acceptOf();
		expect(retryTicket(store.domain, ticket, '2026-11-29T10:06:00Z')).toBeUndefined();
	});

	it('stop 撤回授权并置为 ended/stopped', () => {
		const ticket = acceptOf();
		const result = stopTicket(store.domain, ticket, '2026-11-29T10:10:00Z');
		expect(result.stopped).toBe(true);
		const reloaded = store.domain.getTicket(ticket.id);
		expect(reloaded?.ended?.by).toBe('human');
		expect(reloaded?.ended?.outcome).toBe('stopped');
		expect(ticketStage(reloaded as Ticket)).toEqual({ stage: 'ended' });
	});

	it('stop 再次调用或未知工单被拒', () => {
		expect(stopTicket(store.domain, undefined, '2026-11-29T10:10:00Z').reason).toEqual({
			code: 'stopUnknown',
		});
		const ticket = acceptOf();
		stopTicket(store.domain, ticket, '2026-11-29T10:10:00Z');
		expect(stopTicket(store.domain, store.domain.getTicket(ticket.id), '2026-11-29T10:11:00Z').stopped).toBe(false);
	});

	it('人在 Thread 上发消息可原地恢复（未被人 stop）', () => {
		const ticket = acceptOf();
		// info 模拟 executor 正常结束（非人 stop）
		endTicket(store.domain, ticket, {
			by: 'executor',
			outcome: 'completed',
			now: '2026-11-29T11:00:00Z',
		});
		const ended = store.domain.getTicket(ticket.id) as Ticket;
		const resumed = resumeTicket(store.domain, ended, '2026-11-29T11:30:00Z');
		expect(resumed?.ended).toBeUndefined();
		expect(resumed?.assignments).toHaveLength(2);
		expect(ticketStage(resumed as Ticket)).toEqual({ stage: 'working', action: 'queued' });
	});

	it('被人 stop 的工单不可恢复（需重新 accept）', () => {
		const ticket = acceptOf();
		stopTicket(store.domain, ticket, '2026-11-29T10:10:00Z');
		const ended = store.domain.getTicket(ticket.id) as Ticket;
		expect(resumeTicket(store.domain, ended, '2026-11-29T11:00:00Z')).toBeUndefined();
	});

	it('恢复已结束工单返回 undefined', () => {
		expect(resumeTicket(store.domain, acceptOf(), '2026-11-29T11:00:00Z')).toBeUndefined();
	});

	it('runningAssignment 只取运行中派工', () => {
		const ticket = acceptOf();
		expect(runningAssignment(ticket)).toBeUndefined();
		const running: Assignment = { ...ticket.assignments[0], state: 'running' };
		expect(runningAssignment({ ...ticket, assignments: [running] })?.id).toBe(running.id);
	});

	it('结束工单同时清除待答问题', () => {
		const ticket: Ticket = { ...acceptOf(), attention: { id: 'Q-1', question: '要改哪一页？' } };
		store.domain.upsertTicket(ticket);
		endTicket(store.domain, ticket, {
			by: 'executor',
			outcome: 'dropped',
			now: '2026-11-29T11:00:00Z',
		});
		expect(store.domain.getTicket(ticket.id)?.attention).toBeUndefined();
	});

	it('结束工单收尾：running 派工置 ended、未投递清空、投递失败清除', () => {
		// info 复现缺陷场景：worker 尚未 report ready 时工单被合并结束，
		// 派工停在 running、undelivered 残留、delivery 带失败标记
		const ticket: Ticket = {
			...acceptOf(),
			undelivered: ['input-1'],
			delivery: { error: 'network', at: '2026-11-29T10:05:00Z' },
			assignments: [
				{
					...acceptOf().assignments[0],
					state: 'running',
				},
			],
		};
		store.domain.upsertTicket(ticket);

		endTicket(store.domain, ticket, {
			by: 'executor',
			outcome: 'merged',
			now: '2026-11-29T11:00:00Z',
		});

		const ended = store.domain.getTicket(ticket.id);
		expect(ended?.ended?.outcome).toBe('merged');
		// info 在跑的派工必须随工单一起结束，否则永远停在 running
		expect(ended?.assignments[0].state).toBe('ended');
		expect(ended?.assignments[0].endedAt).toBe('2026-11-29T11:00:00Z');
		expect(ended?.assignments[0].endedReason).toBe('Ticket merged');
		// info 已结束工单的未投递输入不会再被取走，必须清空
		expect(ended?.undelivered).toEqual([]);
		// info 投递失败标记随结束一并清除
		expect(ended?.delivery).toBeUndefined();
	});

	it('已 ended 的派工在结束时不被改写', () => {
		const base = acceptOf();
		const ticket: Ticket = {
			...base,
			assignments: [
				{
					...base.assignments[0],
					state: 'ended',
					endedAt: '2026-11-29T10:30:00Z',
					endedReason: 'worker ready',
				},
			],
		};
		store.domain.upsertTicket(ticket);

		endTicket(store.domain, ticket, {
			by: 'human',
			outcome: 'closed',
			reason: '不需要了',
			now: '2026-11-29T11:00:00Z',
		});

		const ended = store.domain.getTicket(ticket.id);
		expect(ended?.assignments[0].endedAt).toBe('2026-11-29T10:30:00Z');
		expect(ended?.assignments[0].endedReason).toBe('worker ready');
	});
});
