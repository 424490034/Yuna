/** 会话上下文用量与 DSH 会话事件折叠的纯逻辑。 */
import type { DshSessionEvent, DshTokenUsage } from '../vendor/shared/ide/dshSessionEventTypes';

/** 上下文用量分段类别 */
export type SessionContextSegmentKind = 'input' | 'cacheRead' | 'cacheWrite' | 'output';

/** 上下文用量分段 */
export interface SessionContextSegment {
	/** 分段类别 */
	readonly kind: SessionContextSegmentKind;
	/** 该类别 token 数 */
	readonly tokens: number;
}

/** 上下文用量视图模型 */
export interface SessionContextUsageView {
	/** 当前提示词占用（权威或估算口径） */
	readonly usedTokens: number;
	/** 模型窗口上限 */
	readonly maxTokens: number;
	/** 百分比（0-100） */
	readonly percent: number;
	/** 口径来源 */
	readonly source: 'provider' | 'estimate';
	/** 分段用量 */
	readonly segments: readonly SessionContextSegment[];
}

/** 时间线单点（一个已测量步骤） */
export interface SessionContextTimelinePoint {
	/** 轮次 */
	readonly turn: number;
	/** 步骤 */
	readonly step: number;
	/** 该步提示词总占用 */
	readonly promptTokens: number | null;
	/** 相对同轮上一步的增量；同轮首步为 null */
	readonly deltaTokens: number | null;
	/** 步骤开始时间（取 step/start；缺失为 null） */
	readonly startedAt: number | null;
	/** 压缩前后标记 */
	readonly compaction?: { readonly beforeTokens: number | null; readonly afterTokens: number | null };
}

/** 事件折叠结果 */
export interface SessionContextFoldResult {
	/** 按事件顺序排列的时间线 */
	readonly timeline: readonly SessionContextTimelinePoint[];
	/** 最近一次权威 usage */
	readonly latestUsage: DshTokenUsage | null;
}

/** 构造用量视图的入参 */
export interface BuildSessionContextUsageInput {
	/** 最近一次权威 usage */
	readonly latestUsage: DshTokenUsage | null;
	/** 本地估算 token（无权威值时使用） */
	readonly estimateTokens: number | null;
	/** 模型窗口上限（展示口径） */
	readonly maxTokens: number | null;
}

/** 判断是否为有限非负数 */
function isCount(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** 读取对象形态（事件载荷为 JSON 值） */
function asRecord(value: unknown): Record<string, unknown> | null {
	return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** 解析 usage 对象为强类型；缺少 inputTokens/outputTokens 视为未上报 */
function parseUsage(value: unknown): DshTokenUsage | null {
	const record = asRecord(value);
	if (!record || !isCount(record.inputTokens) || !isCount(record.outputTokens)) {
		return null;
	}
	/** 可变 usage 副本（可选桶写入后再按只读类型返回） */
	const parsed = { inputTokens: record.inputTokens, outputTokens: record.outputTokens } as {
		inputTokens: number;
		outputTokens: number;
		totalTokens?: number;
		cacheReadTokens?: number;
		cacheWriteTokens?: number;
		reasoningTokens?: number;
	};
	for (const key of ['totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens'] as const) {
		const value = record[key];
		if (isCount(value)) {
			parsed[key] = value;
		}
	}
	return parsed;
}

/** 提示词总占用（未缓存输入 + 缓存读 + 缓存写） */
export function promptTokensOfUsage(usage: DshTokenUsage): number {
	return (
		(isCount(usage.inputTokens) ? usage.inputTokens : 0) +
		(isCount(usage.cacheReadTokens) ? (usage.cacheReadTokens as number) : 0) +
		(isCount(usage.cacheWriteTokens) ? (usage.cacheWriteTokens as number) : 0)
	);
}

/** 折叠 DSH 持久事件为上下文时间线与最近一次权威 usage */
export function foldSessionContextTimeline(events: readonly DshSessionEvent[]): SessionContextFoldResult {
	/** 步骤开始时间索引（turn:step → time） */
	const stepStarts = new Map<string, number>();
	/** 已测量点（按出现顺序） */
	const points: SessionContextTimelinePoint[] = [];
	/** 同轮最后已测量点的提示词总量 */
	const lastPromptByTurn = new Map<number, number>();
	/** 压缩事件标记：等待下一个测量点附着 */
	let pendingCompaction: { beforeTokens: number | null } | null = null;
	/** 最近一次提示词总量（用于压缩前值） */
	let lastPrompt: number | null = null;
	/** 最近一次权威 usage */
	let latestUsage: DshTokenUsage | null = null;
	/** 最近处理的事件顺序号（跳过重复或乱序旧事件） */
	let lastSeq = -1;

	for (const event of events) {
		if (event.seq <= lastSeq) {
			continue;
		}
		lastSeq = event.seq;
		const data = asRecord(event.data);
		if (!data) {
			continue;
		}

		if (event.type === 'step/start') {
			if (typeof data.turn === 'number' && typeof data.step === 'number') {
				stepStarts.set(`${data.turn}:${data.step}`, event.time);
			}
			continue;
		}

		if (event.type === 'compaction/end' || event.type === 'compaction/prune') {
			if (event.type === 'compaction/end' && typeof data.error === 'string' && data.error.length > 0) {
				continue;
			}
			pendingCompaction = { beforeTokens: lastPrompt };
			continue;
		}

		if (event.type !== 'assistant/message') {
			continue;
		}
		if (typeof data.turn !== 'number' || typeof data.step !== 'number') {
			continue;
		}
		const usage = parseUsage(data.usage);
		if (!usage) {
			continue;
		}
		const turn = data.turn;
		const step = data.step;
		const promptTokens = promptTokensOfUsage(usage);
		const prevInTurn = lastPromptByTurn.get(turn);
		/** 当前测量点（压缩标记附着到压缩后的第一个测量点） */
		const point: SessionContextTimelinePoint = {
			turn,
			step,
			promptTokens,
			deltaTokens: prevInTurn === undefined ? null : promptTokens - prevInTurn,
			startedAt: stepStarts.get(`${turn}:${step}`) ?? null,
			...(pendingCompaction
				? { compaction: { beforeTokens: pendingCompaction.beforeTokens, afterTokens: promptTokens } }
				: {}),
		};
		pendingCompaction = null;
		/** 同 turn:step 重复测量时替换原点，不新增行 */
		const duplicateIndex = points.findIndex((item) => item.turn === turn && item.step === step);
		if (duplicateIndex >= 0) {
			points[duplicateIndex] = point;
		} else {
			points.push(point);
		}
		lastPromptByTurn.set(turn, promptTokens);
		lastPrompt = promptTokens;
		latestUsage = usage;
	}

	return { timeline: points, latestUsage };
}

/** 按权威优先口径生成上下文用量视图 */
export function buildSessionContextUsage(input: BuildSessionContextUsageInput): SessionContextUsageView | null {
	const maxTokens = input.maxTokens;
	if (!isCount(maxTokens) || maxTokens <= 0) {
		return null;
	}
	if (input.latestUsage) {
		const usage = input.latestUsage;
		const usedTokens = promptTokensOfUsage(usage);
		return {
			usedTokens,
			maxTokens,
			percent: Math.min(100, (usedTokens / maxTokens) * 100),
			source: 'provider',
			segments: [
				{ kind: 'input', tokens: usage.inputTokens },
				{ kind: 'cacheRead', tokens: usage.cacheReadTokens ?? 0 },
				{ kind: 'cacheWrite', tokens: usage.cacheWriteTokens ?? 0 },
				{ kind: 'output', tokens: usage.outputTokens },
			],
		};
	}
	if (!isCount(input.estimateTokens)) {
		return null;
	}
	return {
		usedTokens: input.estimateTokens,
		maxTokens,
		percent: Math.min(100, (input.estimateTokens / maxTokens) * 100),
		source: 'estimate',
		segments: [{ kind: 'input', tokens: input.estimateTokens }],
	};
}
