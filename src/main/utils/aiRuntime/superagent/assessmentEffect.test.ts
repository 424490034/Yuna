// info assessmentEffect 单测：评估 → orchestrator 轮 → 失败重试语义
// info 覆盖：评估已清理直接出队、正常派发一轮、轮次失败抛错交给 effect 层退避

import { describe, expect, it } from '@jest/globals';
import { createAssessmentEffectHandler } from './assessmentEffect';
import type { Evaluation } from './evalCore';

/** 构造一份评估 */
function makeEvaluation(overrides: Partial<Evaluation> = {}): Evaluation {
	return {
		id: 'eval-1',
		threadKey: 'channel:telegram:bot1:chat-1',
		triggerIds: ['trg-1'],
		primaryTriggerId: 'trg-1',
		strength: 'explicit',
		actor: { source: 'im', id: 'alice' },
		basis: { source: 'im', via: 'addressed' },
		policyVersion: 'mandate-v1',
		startedAt: '2026-12-01T03:00:00.000Z',
		deadline: '2026-12-01T03:10:00.000Z',
		...overrides,
	};
}

/** 记录派发调用的依赖桩 */
function makeDeps(found: Evaluation | undefined) {
	const dispatched: Array<{ threadId: string; text: string }> = [];
	return {
		dispatched,
		deps: {
			engine: {} as never,
			findEvaluation: () => found,
			tools: () => [],
			dispatchTurn: async (input: { threadId: string; text: string }) => {
				dispatched.push(input);
				return { ok: true as const };
			},
			now: () => '2026-12-01T03:00:01.000Z',
		},
	};
}

describe('assessmentEffect · 评估轮派发', () => {
	it('评估已清理时直接出队，不发起模型轮', async () => {
		const { deps, dispatched } = makeDeps(undefined);
		const handler = createAssessmentEffectHandler(deps);

		await handler({ triggerId: 'eval-gone' });

		expect(dispatched).toHaveLength(0);
	});

	it('显式批次派发一轮 orchestrator 对话，提示含候选与强度', async () => {
		const { deps, dispatched } = makeDeps(makeEvaluation());
		const handler = createAssessmentEffectHandler(deps);

		await handler({ triggerId: 'eval-1' });

		expect(dispatched).toHaveLength(1);
		expect(dispatched[0].text).toContain('trg-1');
		expect(dispatched[0].text).toContain('explicit');
		expect(dispatched[0].text).toContain('orchestrator_route');
	});

	it('推断批次提示引导走 orchestrator_eval + eval_decide', async () => {
		const { deps, dispatched } = makeDeps(makeEvaluation({ strength: 'inferred' }));
		const handler = createAssessmentEffectHandler(deps);

		await handler({ triggerId: 'eval-1' });

		expect(dispatched[0].text).toContain('orchestrator_eval');
	});

	it('轮次失败抛错（交给 effect 层退避重试）', async () => {
		const found = makeEvaluation();
		const deps = {
			engine: {} as never,
			findEvaluation: () => found,
			tools: () => [],
			dispatchTurn: async () => ({ ok: false, finalText: 'model timeout' }),
			now: () => '2026-12-01T03:00:01.000Z',
		};
		const handler = createAssessmentEffectHandler(deps);

		await expect(handler({ triggerId: 'eval-1' })).rejects.toThrow(/model timeout/);
	});
});
