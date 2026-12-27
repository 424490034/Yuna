import {
	buildSessionContextUsage,
	foldSessionContextTimeline,
	promptTokensOfUsage,
} from '../sessionContextTimeline';
import type { DshSessionEvent } from '../../vendor/shared/ide/dshSessionEventTypes';

/** 构造一条已结算助手消息事件 */
function assistantEvent(
	seq: number,
	turn: number,
	step: number,
	usage?: Record<string, number>,
): DshSessionEvent {
	return {
		type: 'assistant/message',
		seq,
		time: 1000 + seq,
		data: {
			turn,
			step,
			message: {
				id: `m${seq}`,
				role: 'assistant',
				content: [],
				source: { kind: 'model', provider: 'p', model: 'm' },
			},
			...(usage ? { usage } : {}),
		},
	};
}

/** 构造步骤开始事件 */
function stepStart(seq: number, turn: number, step: number, time: number): DshSessionEvent {
	return { type: 'step/start', seq, time, data: { turn, step } };
}

/** 构造压缩结束事件 */
function compactionEnd(seq: number, turn: number): DshSessionEvent {
	return { type: 'compaction/end', seq, time: 2000 + seq, data: { compactionId: `c${seq}`, turn } };
}

describe('sessionContextTimeline', () => {
	it('提示词总占用 = 未缓存输入 + 缓存读 + 缓存写', () => {
		expect(promptTokensOfUsage({ inputTokens: 100, outputTokens: 20, cacheReadTokens: 30, cacheWriteTokens: 5 })).toBe(135);
	});

	it('同轮增量按上一个已测量步骤计算，首步为 null，跨轮重置', () => {
		const events: DshSessionEvent[] = [
			stepStart(1, 1, 0, 500),
			assistantEvent(2, 1, 0, { inputTokens: 100, outputTokens: 10 }),
			assistantEvent(3, 1, 1, { inputTokens: 150, outputTokens: 10, cacheReadTokens: 50 }),
			assistantEvent(4, 2, 0, { inputTokens: 210, outputTokens: 10 }),
		];
		const { timeline, latestUsage } = foldSessionContextTimeline(events);
		expect(timeline.map((p) => [p.turn, p.step, p.promptTokens, p.deltaTokens])).toEqual([
			[1, 0, 100, null],
			[1, 1, 200, 100],
			[2, 0, 210, null],
		]);
		expect(timeline[0]?.startedAt).toBe(500);
		expect(latestUsage).toEqual({ inputTokens: 210, outputTokens: 10 });
	});

	it('压缩后负增量并标记下一个测量点的压缩前后值', () => {
		const events: DshSessionEvent[] = [
			assistantEvent(1, 1, 0, { inputTokens: 1000, outputTokens: 10 }),
			compactionEnd(2, 1),
			assistantEvent(3, 1, 1, { inputTokens: 300, outputTokens: 10 }),
		];
		const points = foldSessionContextTimeline(events).timeline;
		expect(points[1]?.deltaTokens).toBe(-700);
		expect(points[1]?.compaction).toEqual({ beforeTokens: 1000, afterTokens: 300 });
	});

	it('没有 usage 的助手消息不进入时间线', () => {
		const events = [assistantEvent(1, 1, 0), assistantEvent(2, 1, 1, { inputTokens: 10, outputTokens: 1 })];
		expect(foldSessionContextTimeline(events).timeline).toHaveLength(1);
	});

	it('权威 usage 优先于估算，并给出百分比与分段', () => {
		const usage = { inputTokens: 100, outputTokens: 20, cacheReadTokens: 50, cacheWriteTokens: 25 };
		const view = buildSessionContextUsage({ latestUsage: usage, estimateTokens: 999, maxTokens: 1000 });
		expect(view).toEqual({
			usedTokens: 175,
			maxTokens: 1000,
			percent: 17.5,
			source: 'provider',
			segments: [
				{ kind: 'input', tokens: 100 },
				{ kind: 'cacheRead', tokens: 50 },
				{ kind: 'cacheWrite', tokens: 25 },
				{ kind: 'output', tokens: 20 },
			],
		});
	});

	it('无权威 usage 时回退估算并标注 estimate；无上限返回 null', () => {
		expect(buildSessionContextUsage({ latestUsage: null, estimateTokens: 250, maxTokens: 1000 })).toMatchObject({
			usedTokens: 250,
			percent: 25,
			source: 'estimate',
			segments: [{ kind: 'input', tokens: 250 }],
		});
		expect(buildSessionContextUsage({ latestUsage: null, estimateTokens: 250, maxTokens: null })).toBeNull();
	});

	it('保留每个步骤的完整 usage 明细、开始时间与测量时间', () => {
		const events: DshSessionEvent[] = [
			stepStart(1, 1, 0, 500),
			assistantEvent(2, 1, 0, {
				inputTokens: 100,
				outputTokens: 20,
				cacheReadTokens: 30,
				cacheWriteTokens: 5,
				reasoningTokens: 7,
				totalTokens: 162,
			}),
		];
		const result = foldSessionContextTimeline(events);
		expect(result.timeline[0]?.startedAt).toBe(500);
		expect(result.timeline[0]?.measuredAt).toBe(1002);
		expect(result.timeline[0]?.usage).toEqual({
			inputTokens: 100,
			cacheReadTokens: 30,
			cacheWriteTokens: 5,
			outputTokens: 20,
			reasoningTokens: 7,
			totalTokens: 162,
		});
		expect(result.startedAt).toBe(500);
		expect(result.endedAt).toBe(1002);
	});

	it('可选 usage 字段缺失保留 null，并取事件序列首末有效时间', () => {
		const events: DshSessionEvent[] = [
			assistantEvent(1, 1, 0, { inputTokens: 10, outputTokens: 2 }),
			{ type: 'step/start', seq: 2, time: 1500, data: { turn: 1, step: 1 } },
		];
		const result = foldSessionContextTimeline(events);
		expect(result.timeline[0]?.usage.reasoningTokens).toBeNull();
		expect(result.timeline[0]?.usage.totalTokens).toBeNull();
		expect(result.startedAt).toBe(1001);
		expect(result.endedAt).toBe(1500);
		expect(foldSessionContextTimeline([]).startedAt).toBeNull();
	});
});
