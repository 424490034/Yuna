// info 视图层单测：十种问题 kind 触发条件、排除规则防重复、漏斗口径、basisFacts 顺序

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import {
  basisFacts,
  decisionList,
  decisionRow,
  executorLoad,
  flowOf,
  problemList,
  ticketDetail,
  ticketList,
  type ViewHost,
} from './views';
import type { Assignment, Ticket } from './ticketCore';
import type { Decision, Evaluation } from './evalCore';

/** 组装工单 */
const ticketOf = (overrides: Partial<Ticket> = {}): Ticket => ({
	id: 'T-1',
	title: '修正登录按钮右边距',
	decisionId: 'D-1',
	mandate: {
		strength: 'explicit',
		policyVersion: 'pv-1',
		basis: { source: 'github', via: 'addressed', sender: 'Alice', addressed: 'mention' },
		actor: { source: 'github', id: 'alice' },
		scope: '登录页',
	},
	assignments: [{ id: 'A-1', state: 'pending', createdAt: '2026-11-29T10:00:00Z' }],
	inputs: [],
	undelivered: [],
	origin: { triggerId: 'trg-1', triggerIds: ['trg-1'] },
	createdAt: '2026-11-29T10:00:00Z',
	updatedAt: '2026-11-29T10:00:00Z',
	...overrides,
});

describe('视图层', () => {
	let stateDir: string;
	let store: SuperAgentStore;

	beforeEach(() => {
		stateDir = mkdtempSync(join(tmpdir(), 'sa-views-'));
		store = openSuperAgentStore(stateDir);
	});

	afterEach(() => {
		store.close();
		rmSync(stateDir, { recursive: true, force: true });
	});

	/** 组装视图输入 */
	const hostOf = (overrides: Partial<ViewHost> = {}): ViewHost => ({
		store: store.domain,
		running: 1,
		maxWorkers: 3,
		paused: false,
		configured: true,
		sources: [{ id: 'github', title: 'GitHub', enabled: true, state: 'ready' }],
		anyoneAllowed: true,
		policyVersion: 'pv-1',
		since: '2026-11-28T10:00:00Z',
		now: '2026-11-29T10:00:00Z',
		...overrides,
	});

	describe('十种问题 kind', () => {
		it('无问题时不产生任何项', () => {
			expect(problemList(hostOf(), [], () => [])).toEqual([]);
		});

		it('setup：安装未完成', () => {
			const problems = problemList(hostOf({ configured: false, setupDetail: '缺少 CLI' }), [], () => []);
			expect(problems).toEqual([{ kind: 'setup', detail: '缺少 CLI' }]);
		});

		it('no-source：没有启用的来源', () => {
			const problems = problemList(
				hostOf({ sources: [{ id: 'github', title: 'GitHub', enabled: false, state: 'ready' }] }),
				[],
				() => [],
			);
			expect(problems.map((p) => p.kind)).toEqual(['no-source']);
		});

		it('no-allowed：白名单为空', () => {
			const problems = problemList(hostOf({ anyoneAllowed: false }), [], () => []);
			expect(problems.map((p) => p.kind)).toEqual(['no-allowed']);
		});

		it('source-error：来源健康报错（仅启用的）', () => {
			const problems = problemList(
				hostOf({
					sources: [
						{ id: 'github', title: 'GitHub', enabled: true, state: 'error', detail: 'token 失效' },
						{ id: 'feishu', title: '飞书', enabled: false, state: 'error' },
					],
				}),
				[],
				() => [],
			);
			expect(problems).toEqual([
				{ kind: 'source-error', sourceId: 'github', title: 'GitHub', detail: 'token 失效' },
			]);
		});

		it('executor-paused：处理已暂停', () => {
			const problems = problemList(hostOf({ paused: true }), [], () => []);
			expect(problems.map((p) => p.kind)).toEqual(['executor-paused']);
		});

		it('runtime-error：核心组件报错，且排除 Source / sync: / evals', () => {
			const problems = problemList(
				hostOf(),
				[
					{ name: 'orchestrator', state: 'error', detail: 'a pass failed', at: 1 },
					{ name: 'github', state: 'error', detail: '来源自己', at: 1 },
					{ name: 'sync:github', state: 'error', detail: '策略同步', at: 1 },
					{ name: 'evals', state: 'error', detail: '由 unavailable 逐条列出', at: 1 },
				],
				() => [],
			);
			expect(problems).toEqual([{ kind: 'runtime-error', title: 'orchestrator', detail: 'a pass failed' }]);
		});

		it('eval-overdue：已送达且超过 deadline', () => {
			const evaluation: Evaluation = {
				id: 'E-1',
				threadKey: 'github:pr:acme/web:238',
				triggerIds: ['trg-1'],
				strength: 'explicit',
				actor: { source: 'github', id: 'alice' },
				basis: { source: 'github', via: 'addressed' },
				policyVersion: 'pv-1',
				startedAt: '2026-11-29T09:00:00Z',
				deliveredAt: '2026-11-29T09:00:00Z',
				deadline: '2026-11-29T09:02:00Z',
			};
			store.domain.upsertEval(evaluation);
			const problems = problemList(hostOf(), [], () => []);
			expect(problems).toEqual([
				{ kind: 'eval-overdue', threadKey: 'github:pr:acme/web:238', refId: 'E-1' },
			]);
		});

		it('未送达的评估不计入超期（还没开始判定）', () => {
			store.domain.upsertEval({
				id: 'E-1',
				threadKey: 'th-1',
				triggerIds: [],
				strength: 'explicit',
				actor: { source: 'github', id: 'alice' },
				basis: { source: 'github', via: 'addressed' },
				policyVersion: 'pv-1',
				startedAt: '2026-11-29T09:00:00Z',
				deadline: '2026-11-29T09:00:01Z',
			});
			expect(problemList(hostOf(), [], () => [])).toEqual([]);
		});

		it('eval-unavailable：只报该 Thread 最新一条，排除已忽略/评估中/已排队', () => {
			const decisionOf = (id: string): Decision => ({
				id,
				evalId: `E-${id}`,
				threadKey: 'th-1',
				triggerIds: ['trg-1'],
				policyVersion: 'pv-1',
				at: '2026-11-29T09:30:00Z',
				kind: 'unavailable',
				reason: [{ code: 'timeout' }],
				strength: 'inferred',
			});
			store.domain.insertDecision(decisionOf('D-1'));
			const problems = problemList(hostOf(), [], () => []);
			expect(problems).toEqual([
				{ kind: 'eval-unavailable', refId: 'D-1', threadKey: 'th-1', detail: 'Assessment timed out' },
			]);

			// info 已忽略则不报
			store.domain.dismissDecision('D-1');
			expect(problemList(hostOf(), [], () => [])).toEqual([]);
		});

		it('eval-unavailable：已有排队 Trigger 时不报', () => {
			store.domain.insertDecision({
				id: 'D-1',
				evalId: 'E-1',
				threadKey: 'th-1',
				triggerIds: [],
				policyVersion: 'pv-1',
				at: '2026-11-29T09:30:00Z',
				kind: 'unavailable',
				reason: [{ code: 'timeout' }],
				strength: 'inferred',
			});
			expect(problemList(hostOf(), [], (key) => (key === 'th-1' ? ['trg-9'] : []))).toEqual([]);
		});

		it('eval-unavailable：同 Thread 已有更新判定时不报', () => {
			store.domain.insertDecision({
				id: 'D-1',
				evalId: 'E-1',
				threadKey: 'th-1',
				triggerIds: [],
				policyVersion: 'pv-1',
				at: '2026-11-29T09:30:00Z',
				kind: 'unavailable',
				reason: [{ code: 'timeout' }],
				strength: 'inferred',
			});
			store.domain.insertDecision({
				id: 'D-2',
				evalId: 'E-2',
				threadKey: 'th-1',
				triggerIds: [],
				policyVersion: 'pv-1',
				at: '2026-11-29T09:40:00Z',
				kind: 'accept',
				reason: [{ code: 'said', values: { text: 'ok' } }],
				strength: 'explicit',
			});
			expect(problemList(hostOf(), [], () => [])).toEqual([]);
		});

		it('outgoing：外发连续失败 3 次', () => {
			store.domain.upsertReceipt({
				id: 'R-1',
				ticketId: 'T-1',
				conversation: 'feishu:chat:1',
				purpose: 'ack',
				text: '已接单',
				seq: 1,
				status: 'failed',
				attempts: 3,
				error: 'rate limited',
				at: 1,
			});
			expect(problemList(hostOf(), [], () => [])).toEqual([
				{ kind: 'outgoing', refId: 'T-1', detail: 'rate limited' },
			]);
		});

		it('外发仅失败 1 次不报（未达连续三次）', () => {
			store.domain.upsertReceipt({
				id: 'R-1',
				conversation: 'feishu:chat:1',
				purpose: 'ack',
				text: '已接单',
				seq: 1,
				status: 'failed',
				attempts: 1,
				at: 1,
			});
			expect(problemList(hostOf(), [], () => [])).toEqual([]);
		});
	});

	describe('漏斗与负载', () => {
		it('漏斗：triggers = received - filtered', () => {
			const flow = flowOf(hostOf(), { received: 100, filtered: 80, dropped: 3 });
			expect(flow.received).toBe(100);
			expect(flow.filtered).toBe(80);
			expect(flow.triggers).toBe(20);
			expect(flow.dropped).toBe(3);
		});

		it('漏斗：判定与接单按 24h 窗口统计', () => {
			store.domain.insertDecision({
				id: 'D-old',
				evalId: 'E-1',
				threadKey: 'th-1',
				triggerIds: [],
				policyVersion: 'pv-1',
				at: '2026-11-20T09:00:00Z',
				kind: 'accept',
				reason: [],
				strength: 'explicit',
			});
			store.domain.insertDecision({
				id: 'D-new',
				evalId: 'E-2',
				threadKey: 'th-2',
				triggerIds: [],
				policyVersion: 'pv-1',
				at: '2026-11-29T09:00:00Z',
				kind: 'accept',
				reason: [],
				strength: 'explicit',
			});
			const flow = flowOf(hostOf(), { received: 10, filtered: 2, dropped: 0 });
			expect(flow.judged).toBe(1);
			expect(flow.accepted).toBe(1);
		});

		it('负载：running 来自执行器，queued 由阶段派生', () => {
			store.domain.upsertTicket(ticketOf({ id: 'T-q1' }));
			store.domain.upsertTicket(
				ticketOf({
					id: 'T-run',
					assignments: [{ id: 'A-1', state: 'running', createdAt: '2026-11-29T10:00:00Z' }] as Assignment[],
				}),
			);
			expect(executorLoad(hostOf({ running: 2, maxWorkers: 5 }))).toEqual({
				running: 2,
				maxWorkers: 5,
				queued: 1,
				idle: 3,
			});
		});
	});

	describe('工单行与详情', () => {
		it('工单行按阶段与动作字段投影', () => {
			store.domain.upsertTicket(
				ticketOf({
					id: 'T-blocked',
					assignments: [
						{
							id: 'A-1',
							state: 'running',
							createdAt: '2026-11-29T10:00:00Z',
							report: { state: 'blocked', summary: '缺设计稿', at: '2026-11-29T10:04:00Z' },
						},
					],
				}),
			);
			const list = ticketList(hostOf(), { stage: 'person', offset: 0, limit: 10 }, () => [
				{ threadKey: 'github:pr:acme/web:238', own: true, context: false },
			]);
			expect(list.items[0].stage).toBe('person');
			expect(list.items[0].action).toBe('blocked');
			expect(list.items[0].actions.retry).toBe(true);
			expect(list.items[0].actions.stop).toBe(true);
			expect(list.items[0].threads[0].key).toBe('github:pr:acme/web:238');
		});

		it('已结束工单不可 stop、不可重试', () => {
			store.domain.upsertTicket(
				ticketOf({
					id: 'T-ended',
					ended: { at: '2026-11-29T11:00:00Z', by: 'human', outcome: 'stopped' },
				}),
			);
			const list = ticketList(hostOf(), { stage: 'ended', offset: 0, limit: 10 }, () => []);
			expect(list.items[0].actions).toEqual({});
		});

		it('详情：basisFacts 按阅读顺序输出', () => {
			const detail = ticketDetail(hostOf(), ticketOf(), [], (id) => (id === 'visual' ? '视觉修正' : id));
			expect(detail.mandate.basisFacts.map((fact) => fact.name)).toEqual([
				'sender',
				'addressed',
			]);
			expect(detail.mandate.scope).toBe('登录页');
		});

		it('分页：超出时有 nextOffset', () => {
			for (let i = 0; i < 5; i += 1) {
				store.domain.upsertTicket(ticketOf({ id: `T-${i}` }));
			}
			const first = ticketList(hostOf(), { stage: 'open', offset: 0, limit: 2 }, () => []);
			expect(first.items).toHaveLength(2);
			expect(first.nextOffset).toBe(2);
			const last = ticketList(hostOf(), { stage: 'open', offset: 4, limit: 2 }, () => []);
			expect(last.items).toHaveLength(1);
			expect(last.nextOffset).toBeUndefined();
		});
	});

	describe('basisFacts 可读化', () => {
		it('准入表路径带 cell，跟进路径带 followup', () => {
			const admission = basisFacts({
				source: 'github',
				via: 'admission',
				cell: 'unlistedAddressed',
				observation: { mode: 'auto' },
			});
			expect(admission.facts).toEqual([
				{ name: 'admission', value: 'unlistedAddressed' },
				{ name: 'mode', value: 'auto' },
			]);

			const followup = basisFacts({ source: 'github', via: 'followup' });
			expect(followup.facts).toEqual([{ name: 'followup' }]);
		});

		it('机器人路径带 bot，规则解析为可读名', () => {
			const result = basisFacts(
				{ source: 'github', via: 'bot', sender: 'CI', addressed: 'mention', rules: ['copy', 'visual'] },
				(id) => `规则-${id}`,
			);
			expect(result.facts).toEqual([
				{ name: 'sender', value: 'CI' },
				{ name: 'bot' },
				{ name: 'addressed', value: 'mention' },
				{ name: 'rules', value: '规则-copy, 规则-visual' },
			]);
			expect(result.legacy).toBe(false);
		});

		it('旧格式 authority 被标记', () => {
			const result = basisFacts({ source: 'github', via: 'followup', authority: 'legacy-x' });
			expect(result.legacy).toBe(true);
			expect(result.facts).toEqual([{ name: 'legacyAuthority', value: 'legacy-x' }]);
		});
	});

	describe('决定列表', () => {
		it('逐规则判定与审计可渲染，unavailable 可忽略', () => {
			store.domain.insertDecision({
				id: 'D-1',
				evalId: 'E-1',
				threadKey: 'th-1',
				triggerIds: ['trg-1'],
				policyVersion: 'pv-1',
				at: '2026-11-29T09:30:00Z',
				kind: 'unavailable',
				reason: [{ code: 'timeout' }],
				strength: 'inferred',
				audit: {
					matches: [{ rule_id: 'visual' }],
					direction: { target_basis: 'undetermined', evidence: '未说明改哪里' },
				},
			});
			const list = decisionList(hostOf(), { offset: 0, limit: 10 }, (id) => `规则-${id}`);
			const row = list.items[0];
			expect(row.kind).toBe('unavailable');
			expect(row.dismissible).toBe(true);
			expect(row.rules).toEqual([{ id: 'visual', name: '规则-visual', matched: true }]);
			expect(row.audit).toEqual({ direction: 'undetermined', evidence: '未说明改哪里' });
			expect(row.reason).toBe('Assessment timed out');
		});

		it('按类型筛选与 24h 窗口', () => {
			store.domain.insertDecision({
				id: 'D-1',
				evalId: 'E-1',
				threadKey: 'th-1',
				triggerIds: [],
				policyVersion: 'pv-1',
				at: '2026-11-29T09:30:00Z',
				kind: 'accept',
				reason: [],
				strength: 'explicit',
			});
			store.domain.insertDecision({
				id: 'D-2',
				evalId: 'E-2',
				threadKey: 'th-2',
				triggerIds: [],
				policyVersion: 'pv-1',
				at: '2026-11-20T09:30:00Z',
				kind: 'ignore',
				reason: [],
				strength: 'inferred',
			});
			expect(decisionList(hostOf(), { kind: 'accept', offset: 0, limit: 10 }).items).toHaveLength(1);
			expect(decisionList(hostOf(), { window24h: true, offset: 0, limit: 10 }).items).toHaveLength(1);
		});

		it('决定行可单独投影', () => {
			const row = decisionRow({
				id: 'D-1',
				evalId: 'E-1',
				threadKey: 'th-1',
				triggerIds: [],
				policyVersion: 'pv-1',
				at: '2026-11-29T09:30:00Z',
				kind: 'ignore',
				reason: [{ code: 'noRuleMatched' }],
				strength: 'inferred',
			});
			expect(row.reason).toBe('No enabled admission rule matched');
			expect(row.dismissible).toBeUndefined();
		});
	});
});
