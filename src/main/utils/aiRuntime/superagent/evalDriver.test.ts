// info evalDriver 单测：Trigger→评估→assessment effect 的生产驱动装配
// info 覆盖：pending 拾取、合批建评估、explicit 判定、幂等（重复 pass 不重复建）、拒绝留痕

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from '@jest/globals';
import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import { createEvalDriver, type EvalDriverDeps } from './evalDriver';
import type { Evaluation } from './evalCore';

/** 建临时状态目录跑一轮断言，结束关闭存储并清理（同步模式避免句柄悬挂） */
function withStore(fn: (store: SuperAgentStore) => void): void {
	const dir = mkdtempSync(join(tmpdir(), 'sa-eval-driver-'));
	const store = openSuperAgentStore(dir);
	try {
		fn(store);
	} finally {
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

/** 构造一条 pending Trigger 记录 */
function makeTrigger(overrides: Partial<Parameters<SuperAgentStore['insertTrigger']>[0]> = {}) {
	const base = {
		id: 'trg-1',
		source: 'im',
		sourceId: 'tg:bot1',
		actor: 'alice',
		human: true,
		objectId: 'msg-1',
		threadKey: 'channel:telegram:bot1:chat-1',
		preview: '请修复登录页的报错',
		at: '2026-12-01T03:00:00.000Z',
		payload: '{"replyToAgent":true}',
		disposition: 'pending' as const,
		nodeId: 'local',
	};
	return { ...base, ...overrides } as Parameters<SuperAgentStore['insertTrigger']>[0];
}

/** 构造驱动依赖：记录评估创建回调 */
function makeDeps(store: SuperAgentStore, created: Evaluation[]): EvalDriverDeps {
	return {
		base: store,
		store: store.domain,
		settings: () => ({
			acceptMode: 'auto',
			sources: {
				im: { allowed: [{ id: 'alice', name: 'Alice' }] },
			},
		}),
		policyVersion: () => 'mandate-v1',
		evalTimeoutMs: () => 120_000,
		now: () => '2026-12-01T03:00:01.000Z',
		onEvaluation: (evaluation) => created.push(evaluation),
	};
}

describe('evalDriver · pending 拾取与建评估', () => {
	it('pending trigger 被 gate 放行后建评估并通知宿主', () => {
		withStore((store) => {
			store.insertTrigger(makeTrigger());
			/** 评估创建记录 */
			const created: Evaluation[] = [];
			const driver = createEvalDriver(makeDeps(store, created));

			const pass = driver.pass();

			expect(pass.created).toBe(1);
			expect(created).toHaveLength(1);
			expect(created[0].threadKey).toBe('channel:telegram:bot1:chat-1');
			// info 评估落库：含批次与 explicit 强度（白名单 + 寻址）
			const evaluation = store.domain.getEvalByThread('channel:telegram:bot1:chat-1');
			expect(evaluation?.triggerIds).toEqual(['trg-1']);
			expect(evaluation?.strength).toBe('explicit');
			// info 批次内 Trigger 置 evaluating
			expect(store.getTrigger('trg-1')?.disposition).toBe('evaluating');
		});
	});

	it('同 Thread 多条 pending 合为一个批次（一条评估）', () => {
		withStore((store) => {
			store.insertTrigger(makeTrigger());
			store.insertTrigger(makeTrigger({ id: 'trg-2', objectId: 'msg-2', at: '2026-12-01T03:00:02.000Z' }));
			/** 评估创建记录 */
			const created: Evaluation[] = [];
			const driver = createEvalDriver(makeDeps(store, created));

			const pass = driver.pass();

			expect(pass.created).toBe(1);
			const evaluation = store.domain.getEvalByThread('channel:telegram:bot1:chat-1');
			expect(evaluation?.triggerIds).toEqual(['trg-1', 'trg-2']);
		});
	});

	it('重复 pass 不重复建评估（幂等）', () => {
		withStore((store) => {
			store.insertTrigger(makeTrigger());
			/** 评估创建记录 */
			const created: Evaluation[] = [];
			const driver = createEvalDriver(makeDeps(store, created));

			driver.pass();
			const pass = driver.pass();

			expect(pass.created).toBe(0);
			expect(created).toHaveLength(1);
		});
	});

	it('gate 拒绝的 trigger 不建评估、disposition 记 filtered', () => {
		withStore((store) => {
			store.insertTrigger(
				makeTrigger({ id: 'trg-x', objectId: 'msg-x', threadKey: 'channel:telegram:bot1:chat-2', actor: 'stranger' }),
			);
			/** 评估创建记录 */
			const created: Evaluation[] = [];
			const driver = createEvalDriver(makeDeps(store, created));

			const pass = driver.pass();

			expect(pass.created).toBe(0);
			expect(created).toHaveLength(0);
			expect(store.getTrigger('trg-x')?.disposition).toBe('filtered');
		});
	});

	it('已有归属决定的 trigger 不再拾取（防重复建单）', () => {
		withStore((store) => {
			store.insertTrigger(makeTrigger());
			/** 评估创建记录 */
			const created: Evaluation[] = [];
			const driver = createEvalDriver(makeDeps(store, created));
			driver.pass();
			/** 首轮建立的评估 */
			const first = created[0];
			expect(first).toBeDefined();
			// info 模拟决定落库：评估删除但 Trigger 仍残留 evaluating
			store.domain.insertDecision({
				id: 'dec-1',
				evalId: first.id,
				threadKey: first.threadKey,
				triggerIds: first.triggerIds,
				policyVersion: first.policyVersion,
				at: '2026-12-01T03:00:02.000Z',
				kind: 'accept',
				reason: [{ code: 'explicitRouted' }],
				strength: first.strength,
				ticketId: 'tkt-1',
			});
			store.domain.deleteEval(first.id);

			const pass = driver.pass();

			expect(pass.created).toBe(0);
			expect(created).toHaveLength(1);
		});
	});
});
