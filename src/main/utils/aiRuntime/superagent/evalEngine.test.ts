// info Eval 编排单测：合批取最强、超时三次升级、判定落库清空评估态

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import {
  batchCandidates,
  createEvaluation,
  expireEvaluation,
  listOverdueEvaluations,
  markEvaluationDelivered,
  queueForEval,
  recordDecision,
  resumeEvaluation,
  type EvalCandidate,
} from './evalEngine';
import { deadlineAfterResume, onEvalTimeout } from './evalCore';

/** 组装候选 */
const candidateOf = (overrides: Partial<EvalCandidate> = {}): EvalCandidate => ({
	triggerId: 'trg-1',
	threadKey: 'github:pr:acme/web:238',
	gate: {
		admissible: true,
		strength: 'inferred',
		basis: { source: 'github', via: 'admission', cell: 'unlistedAddressed' },
	},
	...overrides,
});

describe('Eval 合批', () => {
	it('同 Thread 多条候选合为一批，强度取最强', () => {
		const batch = batchCandidates([
			candidateOf({ triggerId: 'trg-1' }),
			candidateOf({
				triggerId: 'trg-2',
				gate: { admissible: true, strength: 'explicit', basis: { source: 'github', via: 'addressed' } },
			}),
			candidateOf({ triggerId: 'trg-3' }),
		]);
		expect(batch?.triggerIds).toEqual(['trg-1', 'trg-2', 'trg-3']);
		expect(batch?.strength).toBe('explicit');
		expect(batch?.primaryTriggerId).toBe('trg-2');
	});

	it('全部不接纳则无批次', () => {
		expect(
			batchCandidates([candidateOf({ gate: { admissible: false, reason: 'not_a_member' } })]),
		).toBeUndefined();
	});

	it('空列表无批次', () => {
		expect(batchCandidates([])).toBeUndefined();
	});

	it('准入但缺强度/依据的候选被过滤', () => {
		expect(batchCandidates([candidateOf({ gate: { admissible: true } })])).toBeUndefined();
	});
});

describe('Eval 超时升级', () => {
	it('前两次重排，第三次 unavailable', () => {
		expect(onEvalTimeout(0)).toEqual({ action: 'requeue', expired: 1 });
		expect(onEvalTimeout(1)).toEqual({ action: 'requeue', expired: 2 });
		expect(onEvalTimeout(2)).toEqual({ action: 'unavailable', expired: 3 });
	});

	describe('落库行为', () => {
		let stateDir: string;
		let store: SuperAgentStore;

		beforeEach(() => {
			stateDir = mkdtempSync(join(tmpdir(), 'sa-eval-'));
			store = openSuperAgentStore(stateDir);
		});

		afterEach(() => {
			store.close();
			rmSync(stateDir, { recursive: true, force: true });
		});

		/** 建一条评估 */
		const evalOf = (now = '2026-11-29T10:00:00Z') =>
			createEvaluation({
				threadKey: 'github:pr:acme/web:238',
				batch: {
					triggerIds: ['trg-1', 'trg-2'],
					strength: 'explicit',
					primaryTriggerId: 'trg-1',
					actor: { source: 'github', id: 'alice' },
					basis: { source: 'github', via: 'addressed' },
				},
				policyVersion: 'pv-1',
				timeoutMs: 120_000,
				now,
				actor: { source: 'github', id: 'alice' },
			});

		it('超时前两次重排回排队，第三次记 unavailable', () => {
			const first = evalOf();
			store.domain.upsertEval(first);

			expect(expireEvaluation(store.domain, first, '2026-11-29T10:05:00Z')).toBe('requeued');
			expect(store.domain.getThreadEvalState(first.threadKey)?.pending).toEqual(['trg-1', 'trg-2']);
			expect(store.domain.getEvalByThread(first.threadKey)).toBeUndefined();

			const second = evalOf('2026-11-29T10:06:00Z');
			store.domain.upsertEval(second);
			expect(expireEvaluation(store.domain, second, '2026-11-29T10:10:00Z')).toBe('requeued');

			const third = evalOf('2026-11-29T10:11:00Z');
			store.domain.upsertEval(third);
			expect(expireEvaluation(store.domain, third, '2026-11-29T10:15:00Z')).toBe('unavailable');

			const decisions = store.domain.listDecisionsByThread(first.threadKey);
			expect(decisions[0].kind).toBe('unavailable');
			expect(decisions[0].reason).toEqual([{ code: 'timeout' }]);
		});

		it('判定落库后清空评估与该 Thread 的排队计数', () => {
			const evaluation = evalOf();
			store.domain.upsertEval(evaluation);
			queueForEval(store.domain, evaluation.threadKey, ['trg-9'], '2026-11-29T10:00:00Z');
			store.domain.upsertThreadEvalState({
				threadKey: evaluation.threadKey,
				pending: ['trg-9'],
				expired: 2,
			});

			recordDecision(store.domain, {
				evaluation,
				kind: 'ignore',
				reason: [{ code: 'noRuleMatched' }],
				now: '2026-11-29T10:02:00Z',
			});

			expect(store.domain.getEvalByThread(evaluation.threadKey)).toBeUndefined();
			const state = store.domain.getThreadEvalState(evaluation.threadKey);
			expect(state?.pending).toEqual([]);
			expect(state?.expired).toBe(0);
			expect(store.domain.listDecisionsByThread(evaluation.threadKey)[0].kind).toBe('ignore');
		});

		it('判定落库后回写批次 Trigger 终态（dispose 回调收到全部批次 id）', () => {
			const evaluation = evalOf();
			store.domain.upsertEval(evaluation);
			/** 收到的回写批次 */
			const disposed: string[][] = [];

			recordDecision(store.domain, {
				evaluation,
				kind: 'accept',
				reason: [],
				ticketId: 'T-1',
				dispose: (triggerIds) => {
					disposed.push([...triggerIds]);
				},
				now: '2026-11-29T10:02:00Z',
			});

			expect(disposed).toEqual([['trg-1', 'trg-2']]);
		});

		it('缺省不注入 dispose 时不回写', () => {
			const evaluation = evalOf();
			store.domain.upsertEval(evaluation);
			recordDecision(store.domain, {
				evaluation,
				kind: 'ignore',
				reason: [],
				now: '2026-11-29T10:02:00Z',
			});
			expect(store.domain.listDecisionsByThread(evaluation.threadKey)).toHaveLength(1);
		});

		it('送达后才计入超时（未送达永不过期）', () => {
			const evaluation = evalOf();
			store.domain.upsertEval(evaluation);
			// info 未送达：deadline 已过也不算超时
			expect(listOverdueEvaluations(store.domain, '2026-11-29T23:00:00Z')).toHaveLength(0);

			const delivered = markEvaluationDelivered(
				store.domain,
				evaluation,
				'2026-11-29T10:01:00Z',
				120_000,
			);
			expect(Date.parse(delivered.deadline)).toBe(Date.parse('2026-11-29T10:03:00Z'));
			expect(listOverdueEvaluations(store.domain, '2026-11-29T10:04:00Z')).toHaveLength(1);
			expect(listOverdueEvaluations(store.domain, '2026-11-29T10:02:00Z')).toHaveLength(0);
		});

		it('暂停恢复后 deadline 顺延暂停时长', () => {
			const evaluation = {
				...evalOf(),
				deliveredAt: '2026-11-29T10:00:00Z',
				deadline: '2026-11-29T10:02:00Z',
				pausedAt: '2026-11-29T10:01:00Z',
			};
			store.domain.upsertEval(evaluation);
			const resumed = resumeEvaluation(store.domain, evaluation, '2026-11-29T10:06:00Z');
			expect(Date.parse(resumed.deadline)).toBe(Date.parse('2026-11-29T10:07:00Z'));
			expect(resumed.pausedAt).toBeUndefined();
		});
	});
});

describe('deadline 计算', () => {
	it('未暂停时原样返回', () => {
		const evaluation = {
			id: 'e1',
			threadKey: 't',
			triggerIds: [],
			strength: 'explicit' as const,
			actor: { source: 's', id: 'a' },
			basis: { source: 's', via: 'addressed' as const },
			policyVersion: 'pv',
			startedAt: '2026-11-29T10:00:00Z',
			deadline: '2026-11-29T10:02:00Z',
		};
		expect(deadlineAfterResume(evaluation, '2026-11-29T10:10:00Z')).toBe('2026-11-29T10:02:00Z');
	});
});
