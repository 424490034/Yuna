/** 会话总览诊断模型：侧栏摘要与宽抽屉共用的纯计算派生数据。 */
import type { SessionContextTimelinePoint, SessionContextUsageView } from './sessionContextTimeline';
import { buildAgentRows, buildAgentSummary } from './sessionOverviewDiagnosticsAgents';
import { buildJobViews, buildJobSummary } from './sessionOverviewDiagnosticsJobs';
import type {
	BuildSessionOverviewDiagnosticsInput,
	SessionOverviewContextMeter,
	SessionOverviewContextSummary,
	SessionOverviewDiagnostics,
	SessionOverviewStepView,
	SessionOverviewTokenTotals,
} from './sessionOverviewDiagnosticsTypes';

export type {
	BuildSessionOverviewDiagnosticsInput,
	SessionOverviewContextMeter,
	SessionOverviewContextSummary,
	SessionOverviewDiagnostics,
	SessionOverviewStats,
	SessionOverviewStepView,
	SessionOverviewTokenTotals,
} from './sessionOverviewDiagnosticsTypes';
export type {
	SessionOverviewAgentRow,
	SessionOverviewAgentSummary,
} from './sessionOverviewDiagnosticsAgents';
export type {
	SessionOverviewJobSummary,
	SessionOverviewJobView,
} from './sessionOverviewDiagnosticsJobs';

/** 读取有限数值 */
function isFiniteNumber(value: number | null | undefined): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

/** 构建步骤展示行并附加占窗口比例与命中率 */
function buildStepViews(
	timeline: readonly SessionContextTimelinePoint[],
	windowTokens: number | null,
): SessionOverviewStepView[] {
	return timeline.map((point) => {
		const promptTokens = point.promptTokens ?? 0;
		return {
			...point,
			key: `${point.turn}:${point.step}`,
			occupancyPercent:
				windowTokens !== null && windowTokens > 0 ? (promptTokens / windowTokens) * 100 : null,
			cacheHitRate: promptTokens > 0 ? point.usage.cacheReadTokens / promptTokens : null,
		};
	});
}

/** 累计各步骤 token 明细 */
function buildTokenTotals(steps: readonly SessionOverviewStepView[]): SessionOverviewTokenTotals {
	const totals = {
		inputTokens: 0,
		cacheReadTokens: 0,
		cacheWriteTokens: 0,
		outputTokens: 0,
		reasoningTokens: null as number | null,
	};
	for (const step of steps) {
		totals.inputTokens += step.usage.inputTokens;
		totals.cacheReadTokens += step.usage.cacheReadTokens;
		totals.cacheWriteTokens += step.usage.cacheWriteTokens;
		totals.outputTokens += step.usage.outputTokens;
		if (step.usage.reasoningTokens !== null) {
			totals.reasoningTokens = (totals.reasoningTokens ?? 0) + step.usage.reasoningTokens;
		}
	}
	return totals;
}

/** 计算会话耗时：优先使用步骤时间，缺失时使用事件序列首末时间 */
function resolveDuration(
	steps: readonly SessionOverviewStepView[],
	eventStartedAt: number | null,
	eventEndedAt: number | null,
): number | null {
	const starts: number[] = [];
	const ends: number[] = [];
	if (isFiniteNumber(eventStartedAt)) {
		starts.push(eventStartedAt);
	}
	if (isFiniteNumber(eventEndedAt)) {
		ends.push(eventEndedAt);
	}
	for (const step of steps) {
		if (isFiniteNumber(step.startedAt)) {
			starts.push(step.startedAt);
		} else if (isFiniteNumber(step.measuredAt)) {
			starts.push(step.measuredAt);
		}
		if (isFiniteNumber(step.measuredAt)) {
			ends.push(step.measuredAt);
		}
	}
	if (starts.length === 0 || ends.length === 0) {
		return null;
	}
	const startedAt = Math.min(...starts);
	const endedAt = Math.max(...ends);
	return endedAt >= startedAt ? endedAt - startedAt : null;
}

/** 计算上下文摘要 */
function buildContextSummary(
	usage: SessionContextUsageView | null,
	meter: SessionOverviewContextMeter | null,
): SessionOverviewContextSummary | null {
	if (!usage || !isFiniteNumber(usage.maxTokens) || usage.maxTokens <= 0) {
		return null;
	}
	const promptTokens = usage.segments
		.filter((segment) => segment.kind !== 'output')
		.reduce((sum, segment) => sum + segment.tokens, 0);
	const cacheReadTokens = usage.segments.find((segment) => segment.kind === 'cacheRead')?.tokens ?? 0;
	const thresholdTokens =
		meter && isFiniteNumber(meter.maxTokens) && meter.maxTokens > 0 ? meter.maxTokens : null;
	return {
		usedTokens: usage.usedTokens,
		windowTokens: usage.maxTokens,
		percent: Math.min(100, Math.max(0, usage.percent)),
		source: usage.source,
		remainingTokens: Math.max(0, usage.maxTokens - usage.usedTokens),
		thresholdTokens,
		thresholdPercent: thresholdTokens !== null ? (thresholdTokens / usage.maxTokens) * 100 : null,
		isDefaultMax: meter?.isDefaultMax === true,
		isMaxContext: meter?.isMaxContext === true,
		cacheHitRate:
			usage.source === 'provider' && promptTokens > 0 ? cacheReadTokens / promptTokens : null,
		segments: usage.segments,
	};
}

/** 构建共享诊断模型（纯函数，不读取系统时间） */
export function buildSessionOverviewDiagnostics(
	input: BuildSessionOverviewDiagnosticsInput,
): SessionOverviewDiagnostics {
	const windowTokens = input.usage && input.usage.maxTokens > 0 ? input.usage.maxTokens : null;
	const steps = buildStepViews(input.timeline, windowTokens);
	const context = buildContextSummary(input.usage, input.contextMeter);
	const compactionCount = steps.filter((step) => step.compaction !== undefined).length;
	const promptValues = steps
		.map((step) => step.promptTokens)
		.filter((value): value is number => value !== null);
	const currentPromptTokens =
		promptValues.length > 0 ? (promptValues[promptValues.length - 1] ?? null) : (context?.usedTokens ?? null);
	const now = isFiniteNumber(input.now) ? input.now : null;
	const jobs = buildJobViews(input.jobs, now);
	const agents = buildAgentRows(input.agentsById);
	return {
		stats: {
			turnCount: new Set(steps.map((step) => step.turn)).size,
			stepCount: steps.length,
			durationMs: resolveDuration(steps, input.eventStartedAt, input.eventEndedAt),
			compactionCount,
			peakPromptTokens: promptValues.length > 0 ? Math.max(...promptValues) : null,
			currentPromptTokens,
		},
		totals: buildTokenTotals(steps),
		context,
		steps,
		agents,
		agentSummary: buildAgentSummary(agents),
		jobs,
		jobSummary: buildJobSummary(jobs),
	};
}
