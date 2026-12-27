/** 会话总览诊断模型的公开类型。 */
import type { AgentSessionSnapshotAgent } from '../types/agentSessionTypes';
import type { AsyncJobSnapshot } from '../types/asyncJobTypes';
import type {
	SessionContextSegment,
	SessionContextTimelinePoint,
	SessionContextUsageView,
} from './sessionContextTimeline';
import type {
	SessionOverviewAgentRow,
	SessionOverviewAgentSummary,
} from './sessionOverviewDiagnosticsAgents';
import type {
	SessionOverviewJobSummary,
	SessionOverviewJobView,
} from './sessionOverviewDiagnosticsJobs';

/** 诊断模型读取的上下文计量元数据 */
export interface SessionOverviewContextMeter {
	/** 压缩触发阈值（token） */
	readonly maxTokens: number;
	/** 名义上下文窗口（token） */
	readonly windowTokens: number;
	/** 是否使用默认窗口上限 */
	readonly isDefaultMax: boolean;
	/** 是否开启更大上下文 */
	readonly isMaxContext?: boolean;
}

/** 诊断模型入参 */
export interface BuildSessionOverviewDiagnosticsInput {
	/** 折叠后的步骤时间线 */
	readonly timeline: readonly SessionContextTimelinePoint[];
	/** 上下文用量视图 */
	readonly usage: SessionContextUsageView | null;
	/** 上下文计量元数据 */
	readonly contextMeter: SessionOverviewContextMeter | null;
	/** 事件序列最早时间 */
	readonly eventStartedAt: number | null;
	/** 事件序列最晚时间 */
	readonly eventEndedAt: number | null;
	/** 子智能体索引 */
	readonly agentsById: Readonly<Record<string, AgentSessionSnapshotAgent>> | null;
	/** 后台任务快照 */
	readonly jobs: readonly AsyncJobSnapshot[];
	/** 抽屉秒级时钟提供的当前时间（侧栏不传） */
	readonly now?: number | null;
}

/** 会话级统计 */
export interface SessionOverviewStats {
	/** 轮次数 */
	readonly turnCount: number;
	/** 步骤数 */
	readonly stepCount: number;
	/** 会话耗时（毫秒） */
	readonly durationMs: number | null;
	/** 压缩次数 */
	readonly compactionCount: number;
	/** 峰值提示词占用 */
	readonly peakPromptTokens: number | null;
	/** 当前提示词占用 */
	readonly currentPromptTokens: number | null;
}

/** 全步骤累计 token（推理为独立明细，未上报时为 null） */
export interface SessionOverviewTokenTotals {
	/** 非缓存输入累计 */
	readonly inputTokens: number;
	/** 缓存读取累计 */
	readonly cacheReadTokens: number;
	/** 缓存写入累计 */
	readonly cacheWriteTokens: number;
	/** 输出累计 */
	readonly outputTokens: number;
	/** 推理累计（全部未上报时为 null） */
	readonly reasoningTokens: number | null;
}

/** 上下文摘要 */
export interface SessionOverviewContextSummary {
	/** 当前占用 */
	readonly usedTokens: number;
	/** 名义窗口上限 */
	readonly windowTokens: number;
	/** 占窗口百分比（0-100） */
	readonly percent: number;
	/** 口径来源 */
	readonly source: 'provider' | 'estimate';
	/** 剩余窗口 */
	readonly remainingTokens: number;
	/** 压缩阈值（无 meter 时为 null） */
	readonly thresholdTokens: number | null;
	/** 压缩阈值占窗口百分比 */
	readonly thresholdPercent: number | null;
	/** 是否默认窗口上限 */
	readonly isDefaultMax: boolean;
	/** 是否开启更大上下文 */
	readonly isMaxContext: boolean;
	/** 缓存命中率（0-1） */
	readonly cacheHitRate: number | null;
	/** 四类用量分段 */
	readonly segments: readonly SessionContextSegment[];
}

/** 步骤展示行 */
export interface SessionOverviewStepView extends SessionContextTimelinePoint {
	/** 稳定 key */
	readonly key: string;
	/** 占窗口百分比 */
	readonly occupancyPercent: number | null;
	/** 缓存命中率（0-1） */
	readonly cacheHitRate: number | null;
}

/** 会话总览完整诊断模型 */
export interface SessionOverviewDiagnostics {
	/** 会话统计 */
	readonly stats: SessionOverviewStats;
	/** 累计 token */
	readonly totals: SessionOverviewTokenTotals;
	/** 上下文摘要 */
	readonly context: SessionOverviewContextSummary | null;
	/** 步骤展示行 */
	readonly steps: readonly SessionOverviewStepView[];
	/** 子智能体层级行 */
	readonly agents: readonly SessionOverviewAgentRow[];
	/** 子智能体状态汇总 */
	readonly agentSummary: SessionOverviewAgentSummary;
	/** 后台任务展示行 */
	readonly jobs: readonly SessionOverviewJobView[];
	/** 后台任务状态汇总 */
	readonly jobSummary: SessionOverviewJobSummary;
}
