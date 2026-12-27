import type { AgentSessionSnapshotAgent } from '../../types/agentSessionTypes';
import type { AsyncJobSnapshot } from '../../types/asyncJobTypes';
import type { DshSessionEvent } from '../../vendor/shared/ide/dshSessionEventTypes';
import {
	buildSessionContextUsage,
	foldSessionContextTimeline,
} from '../sessionContextTimeline';
import { buildSessionOverviewDiagnostics } from '../sessionOverviewDiagnostics';

/** 构造步骤开始事件 */
function stepStart(seq: number, turn: number, step: number, time: number): DshSessionEvent {
	return { type: 'step/start', seq, time, data: { turn, step } };
}

/** 构造助手消息事件 */
function assistant(
	seq: number,
	turn: number,
	step: number,
	time: number,
	usage: Record<string, number>,
): DshSessionEvent {
	return {
		type: 'assistant/message',
		seq,
		time,
		data: {
			turn,
			step,
			message: { id: `m${seq}`, role: 'assistant', content: [], source: { kind: 'model', provider: 'p', model: 'm' } },
			usage,
		},
	};
}

/** 构造含两轮三步与一次压缩的事件 */
function timelineEvents(): DshSessionEvent[] {
	return [
		stepStart(0, 1, 0, 1000),
		assistant(1, 1, 0, 1100, {
			inputTokens: 100,
			cacheReadTokens: 20,
			cacheWriteTokens: 5,
			outputTokens: 10,
			reasoningTokens: 3,
			totalTokens: 138,
		}),
		stepStart(2, 1, 1, 1300),
		assistant(3, 1, 1, 1400, {
			inputTokens: 100,
			cacheReadTokens: 100,
			cacheWriteTokens: 5,
			outputTokens: 10,
			reasoningTokens: 2,
			totalTokens: 217,
		}),
		{ type: 'compaction/end', seq: 4, time: 1500, data: { compactionId: 'c1', turn: 1 } },
		assistant(5, 2, 0, 1600, { inputTokens: 60, outputTokens: 5 }),
	];
}

/** 构造子智能体 */
function agent(
	id: string,
	parentAgentId: string | null,
	status: AgentSessionSnapshotAgent['status'],
	updatedAt: number,
): AgentSessionSnapshotAgent {
	return {
		id,
		parentAgentId,
		parentToolCallId: '',
		title: id,
		runProfile: 'explore',
		background: false,
		status,
		lastOutputSummary: '',
		lastInputSummary: '',
		lastResultSummary: '',
		transcriptPath: null,
		startedAt: updatedAt - 10,
		updatedAt,
		closedAt: null,
		contextMode: 'none',
		contextTurns: null,
		childAgentIds: [],
		lastError: null,
		messages: [],
	};
}

/** 构造后台任务 */
function job(
	id: string,
	status: AsyncJobSnapshot['status'],
	startTime = 1000,
	endTime?: number,
): AsyncJobSnapshot {
	return {
		id,
		type: 'shell',
		status,
		label: id,
		startTime,
		...(endTime !== undefined ? { endTime } : {}),
		progressText: '',
		truncated: false,
		widgetInputs: [],
	};
}

describe('sessionOverviewDiagnostics', () => {
	it('空数据返回全空模型且不产生 NaN', () => {
		const result = buildSessionOverviewDiagnostics({
			timeline: [],
			usage: null,
			contextMeter: null,
			eventStartedAt: null,
			eventEndedAt: null,
			agentsById: null,
			jobs: [],
		});
		expect(result.stats).toEqual({
			turnCount: 0,
			stepCount: 0,
			durationMs: null,
			compactionCount: 0,
			peakPromptTokens: null,
			currentPromptTokens: null,
		});
		expect(result.totals).toEqual({
			inputTokens: 0,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			outputTokens: 0,
			reasoningTokens: null,
		});
		expect(result.context).toBeNull();
		expect(result.steps).toEqual([]);
		expect(result.agents).toEqual([]);
		expect(result.jobs).toEqual([]);
		expect(result.agentSummary.total).toBe(0);
		expect(result.jobSummary.total).toBe(0);
	});

	it('汇总步骤、累计 token、上下文与压缩信息', () => {
		const folded = foldSessionContextTimeline(timelineEvents());
		const usage = buildSessionContextUsage({
			latestUsage: folded.latestUsage,
			estimateTokens: 1,
			maxTokens: 1000,
		});
		const result = buildSessionOverviewDiagnostics({
			timeline: folded.timeline,
			usage,
			contextMeter: { maxTokens: 800, windowTokens: 1000, isDefaultMax: false, isMaxContext: true },
			eventStartedAt: folded.startedAt,
			eventEndedAt: folded.endedAt,
			agentsById: null,
			jobs: [],
		});
		expect(result.steps.map((step) => step.key)).toEqual(['1:0', '1:1', '2:0']);
		expect(result.steps[0]?.occupancyPercent).toBe(12.5);
		expect(result.steps[1]?.cacheHitRate).toBeCloseTo(100 / 205);
		expect(result.steps[2]?.deltaTokens).toBeNull();
		expect(result.steps[2]?.compaction).toEqual({ beforeTokens: 205, afterTokens: 60 });
		expect(result.stats).toEqual({
			turnCount: 2,
			stepCount: 3,
			durationMs: 600,
			compactionCount: 1,
			peakPromptTokens: 205,
			currentPromptTokens: 60,
		});
		expect(result.totals).toEqual({
			inputTokens: 260,
			cacheReadTokens: 120,
			cacheWriteTokens: 10,
			outputTokens: 25,
			reasoningTokens: 5,
		});
		expect(result.context).toMatchObject({
			usedTokens: 60,
			windowTokens: 1000,
			percent: 6,
			source: 'provider',
			remainingTokens: 940,
			thresholdTokens: 800,
			thresholdPercent: 80,
			isDefaultMax: false,
			isMaxContext: true,
			cacheHitRate: 0,
		});
	});

	it('估算口径下缓存命中率为 null，零分母不产生 Infinity', () => {
		const usage = buildSessionContextUsage({ latestUsage: null, estimateTokens: 250, maxTokens: 1000 });
		const result = buildSessionOverviewDiagnostics({
			timeline: [],
			usage,
			contextMeter: { maxTokens: 0, windowTokens: 1000, isDefaultMax: true },
			eventStartedAt: null,
			eventEndedAt: null,
			agentsById: null,
			jobs: [],
		});
		expect(result.context?.source).toBe('estimate');
		expect(result.context?.remainingTokens).toBe(750);
		expect(result.context?.cacheHitRate).toBeNull();
		expect(result.context?.thresholdTokens).toBeNull();
		expect(result.context?.isDefaultMax).toBe(true);
	});

	it('子智能体按根到子级展平并统计状态，孤儿提升为根', () => {
		const agentsById: Record<string, AgentSessionSnapshotAgent> = {
			r1: agent('r1', null, 'running', 100),
			r2: agent('r2', null, 'completed', 200),
			c1: agent('c1', 'r1', 'failed', 300),
			g1: agent('g1', 'c1', 'completed', 350),
			c2: agent('c2', 'r2', 'waiting_input', 150),
			orphan: agent('orphan', 'missing', 'completed', 400),
		};
		const result = buildSessionOverviewDiagnostics({
			timeline: [],
			usage: null,
			contextMeter: null,
			eventStartedAt: null,
			eventEndedAt: null,
			agentsById,
			jobs: [],
		});
		expect(result.agents.map((row) => [row.agent.id, row.depth])).toEqual([
			['orphan', 0],
			['r2', 0],
			['c2', 1],
			['r1', 0],
			['c1', 1],
			['g1', 2],
		]);
		expect(result.agentSummary).toEqual({
			total: 6,
			running: 1,
			waitingInput: 1,
			completed: 3,
			failed: 1,
		});
	});

	it('后台任务保留全部顺序并计算已结束与运行中耗时', () => {
		const result = buildSessionOverviewDiagnostics({
			timeline: [],
			usage: null,
			contextMeter: null,
			eventStartedAt: null,
			eventEndedAt: null,
			agentsById: null,
			jobs: [
				job('run', 'running', 1000),
				job('done', 'completed', 1000, 1500),
				job('fail', 'failed', 2000),
				job('cancel', 'cancelled', 2000, 2200),
			],
			now: 4000,
		});
		expect(result.jobs.map((row) => [row.key, row.durationMs])).toEqual([
			['run', 3000],
			['done', 500],
			['fail', null],
			['cancel', 200],
		]);
		expect(result.jobSummary).toEqual({
			total: 4,
			running: 1,
			completed: 1,
			failed: 1,
			cancelled: 1,
		});
		const withoutNow = buildSessionOverviewDiagnostics({
			timeline: [],
			usage: null,
			contextMeter: null,
			eventStartedAt: null,
			eventEndedAt: null,
			agentsById: null,
			jobs: [job('run', 'running', 1000)],
		});
		expect(withoutNow.jobs[0]?.durationMs).toBeNull();
	});
});
