/**
 * waitKernelCore — 等待内核（纯逻辑）。
 *
 * 等待的唤醒源集合：任务结算 / 服务结束 / 消息到达 / 等待上限 / 中止。
 * 后台任务等待与子 agent 等待共用本内核，避免两套等待语义分叉。
 */

/** 等待结束原因 */
export type WaitOutcome = 'completed' | 'message' | 'timeout' | 'aborted';

/** 空闲等待阶梯（毫秒）：单次空闲等待上限逐级放宽 */
export const WAIT_LADDER_MS = [5_000, 10_000, 30_000, 60_000, 300_000] as const;

/** 两次空闲等待间隔超过该值视为中间做过别的事，阶梯回到起点 */
export const WAIT_LADDER_RESET_MS = 60_000;

/** 连续空闲等待达到该级别后附加「先推进别的任务」提醒 */
export const WAIT_IDLE_NOTICE_RUNG = 1;

/** 缺省单次等待上限（阶梯起点） */
export const WAIT_DEFAULT_LIMIT_MS = WAIT_LADDER_MS[0];

/** 单次等待绝对上限（阶梯顶层） */
export const WAIT_MAX_LIMIT_MS = WAIT_LADDER_MS[WAIT_LADDER_MS.length - 1];

/** 空闲等待连续状态：跨多次调用记录级别与累计等待时长 */
export interface WaitIdleStreak {
	/** 最近一次空闲等待所在级别 */
	rung: number;
	/** 最近一次空闲等待结束时刻（毫秒） */
	endedAt: number;
	/** 连续空闲等待累计等待时长（毫秒） */
	waitedMs: number;
}

/** 超时文案附带的阶梯信息 */
export interface WaitElapsedInfo {
	/** 本次实际等待时长（毫秒） */
	waitedMs: number;
	/** 本次等待所在阶梯级别 */
	rung: number;
}

/** 等待结束结果 */
export type WaitResult = {
	/** 结束原因 */
	outcome: WaitOutcome;
	/** 结束原因文案 */
	text: string;
	/** 实际等待时长（毫秒） */
	elapsedMs: number;
};

/** 等待请求 */
export type WaitRequest = {
	/** 等待上限（毫秒）；缺省取当前阶梯窗口 */
	limitMs?: number;
	/** 是否可被中止 */
	abortable?: boolean;
	/** 等待对象描述（用于文案） */
	subject?: string;
};

/** 后台作业等待视图（服务层映射 IdeAsyncJob 后传入，避免核心依赖运行时类型） */
export interface WaitJobView {
	/** 任务 id */
	id: string;
	/** 任务状态 */
	status: 'running' | 'completed' | 'failed' | 'cancelled';
	/** 任务标签 */
	label: string;
	/** 完成结果文本 */
	resultText?: string;
	/** 失败原因文本 */
	errorText?: string;
	/** 结果是否已投递/消费 */
	delivered?: boolean;
	/** 结算时刻（毫秒；running 时缺省） */
	settledAtMs?: number;
	/** 进入本次调用时是否仍有排队中的完成推送 */
	deliveryPending?: boolean;
}

/** 投递四态：结果如何到达本次调用方 */
export type WaitDeliveryState = 'consumed' | 'delivered-now' | 'snapshot-handover' | 'late';

/** 投递四态判定事实 */
export interface WaitDeliveryFacts {
	/** 进入本次调用时任务是否已结算 */
	settledAtEntry: boolean;
	/** 进入本次调用时结果是否已被消费 */
	deliveredAtEntry: boolean;
	/** 进入本次调用时是否仍有排队中的完成推送 */
	deliveryPending: boolean;
	/** 任务结算时刻（毫秒） */
	settledAtMs?: number;
	/** 本次调用开始时刻（毫秒） */
	startedAtMs: number;
}

/** 投递文案 */
export interface WaitDeliveryLabel {
	/** 四态 */
	state: WaitDeliveryState;
	/** 面向模型的单行说明 */
	line: string;
}

/**
 * 把阶梯级别收敛到合法下标。
 * @param rung 阶梯级别
 * @returns 合法下标
 */
function clampWaitRung(rung: number): number {
	if (!Number.isFinite(rung)) {
		return 0;
	}
	return Math.min(Math.max(Math.floor(rung), 0), WAIT_LADDER_MS.length - 1);
}

/**
 * 计算本次空闲等待所在级别：背靠背等待升一级，间隔过久回到起点。
 * @param streak 上一次空闲等待状态
 * @param now 本次调用开始时刻（毫秒）
 * @returns 本次阶梯级别
 */
export function resolveWaitRung(streak: WaitIdleStreak | undefined, now: number): number {
	if (!streak || now - streak.endedAt >= WAIT_LADDER_RESET_MS) {
		return 0;
	}
	return clampWaitRung(streak.rung + 1);
}

/**
 * 读取指定级别的单次等待窗口。
 * @param rung 阶梯级别
 * @returns 窗口时长（毫秒）
 */
export function waitLadderWindowMs(rung: number): number {
	return WAIT_LADDER_MS[clampWaitRung(rung)];
}

/**
 * 读取紧接着再等待可获得的上限。
 * @param rung 当前阶梯级别
 * @returns 下一次窗口时长（毫秒）
 */
export function waitLadderNextWindowMs(rung: number): number {
	return WAIT_LADDER_MS[clampWaitRung(clampWaitRung(rung) + 1)];
}

/**
 * 归一化等待上限：缺省取当前阶梯窗口，模型只能传更短的上限。
 * @param requested 模型请求的上限（毫秒）
 * @param rung 当前阶梯级别
 * @returns 生效上限（毫秒）
 */
export function resolveWaitLimit(requested: number | undefined, rung: number): number {
	const windowMs = waitLadderWindowMs(rung);
	if (typeof requested !== 'number' || !Number.isFinite(requested) || requested <= 0) {
		return windowMs;
	}
	return Math.min(Math.floor(requested), windowMs);
}

/**
 * 格式化等待时长（毫秒）。
 * @param ms 时长（毫秒）
 * @returns 可读时长
 */
export function formatWaitDuration(ms: number): string {
	const safe = Math.max(0, ms);
	if (safe < 1_000) {
		return `${Math.round(safe)}ms`;
	}
	const totalSeconds = safe / 1_000;
	if (totalSeconds < 60) {
		return `${totalSeconds.toFixed(1)}s`;
	}
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = Math.round(totalSeconds - minutes * 60);
	return seconds === 0 ? `${minutes}m` : `${minutes}m${seconds}s`;
}

/**
 * 超时说明：本次已等待多久，紧接着再 wait 可等待多久。
 * @param input 说明对象与阶梯信息
 * @returns 单行说明
 */
export function formatWaitElapsedReport(input: {
	/** 说明主体 */
	what: string;
	/** 本次实际等待时长（毫秒） */
	waitedMs: number;
	/** 本次阶梯级别 */
	rung: number;
}): string {
	const nextMs = waitLadderNextWindowMs(input.rung);
	return `${input.what} after ${formatWaitDuration(input.waitedMs)}; a back-to-back wait allows up to ${formatWaitDuration(nextMs)}.`;
}

/**
 * 连续空闲等待提醒：等待不是进展，并禁止用 sleep 任务延长等待。
 * @param waitedMs 连续空闲等待累计时长（毫秒）
 * @returns 提醒文案
 */
export function formatWaitIdleNotice(waitedMs: number): string {
	return (
		`Nothing new after ${formatWaitDuration(waitedMs)} of back-to-back waits. ` +
		'Waiting is not progress: each response MUST advance the task. ' +
		'Make as much progress as you can on everything that does not need what you are waiting on; ' +
		'call wait again only once nothing else is left, and NEVER start `sleep` jobs to wait longer. ' +
		'Results and messages arrive on their own.'
	);
}

/**
 * 选择本次 wait 的目标：
 * - 指定 jobId：命中即返回（含已结算/已消费，供调用方直接回报状态）；
 * - 未指定：返回全部运行中 + 已结算未消费任务（已投递结果不再重复等待）。
 * @param jobs 当前线程作业视图
 * @param jobId 可选指定任务 id
 * @returns 目标列表（保持输入顺序）
 */
export function resolveWaitTargets(jobs: readonly WaitJobView[], jobId?: string): WaitJobView[] {
	const id = jobId?.trim();
	if (id) {
		return jobs.filter((job) => job.id === id);
	}
	return jobs.filter(
		(job) => job.status === 'running' || (job.status !== 'cancelled' && job.delivered !== true),
	);
}

/** 目标中可立即消费的已结算结果 id（completed/failed 且未投递） */
export function selectConsumableWaitJobIds(targets: readonly WaitJobView[]): string[] {
	return targets
		.filter(
			(job) =>
				(job.status === 'completed' || job.status === 'failed') &&
				job.delivered !== true,
		)
		.map((job) => job.id);
}

/** 目标中是否已有结算结果（running 之外均算结算） */
export function hasSettledWaitTarget(targets: readonly WaitJobView[]): boolean {
	return targets.some((job) => job.status !== 'running');
}

/**
 * 判定投递四态：入口已消费 / 本次调用送达 / 快照接管排队推送 / 迟交付。
 * @param facts 判定事实
 * @returns 四态
 */
export function resolveWaitDeliveryState(facts: WaitDeliveryFacts): WaitDeliveryState {
	if (facts.deliveredAtEntry) {
		return 'consumed';
	}
	if (!facts.settledAtEntry) {
		return 'delivered-now';
	}
	if (facts.deliveryPending) {
		return 'snapshot-handover';
	}
	return 'late';
}

/**
 * 生成单个已结算任务的投递说明。
 * @param facts 判定事实
 * @returns 四态与说明文案
 */
export function formatWaitDeliveryLabel(facts: WaitDeliveryFacts): WaitDeliveryLabel {
	const state = resolveWaitDeliveryState(facts);
	const ageMs =
		facts.settledAtMs !== undefined && facts.startedAtMs > facts.settledAtMs
			? facts.startedAtMs - facts.settledAtMs
			: undefined;
	const before = ageMs === undefined ? '' : ` (it finished ${formatWaitDuration(ageMs)} before this call)`;
	const tail = ageMs === undefined ? '' : ` — it had already finished ${formatWaitDuration(ageMs)} before this call`;
	switch (state) {
		case 'consumed':
			return { state, line: 'Delivery: already delivered or recovered.' };
		case 'delivered-now':
			return {
				state,
				line: 'Delivery: delivered by this wait — it finished while you were waiting.',
			};
		case 'snapshot-handover':
			return {
				state,
				line:
					`Delivery: handed over by this snapshot${before} — ` +
					'this snapshot superseded its queued completion push, so no duplicate result follows.',
			};
		case 'late':
		default:
			return {
				state: 'late',
				line: `Delivery: not auto-delivered; recovered by this snapshot${tail}.`,
			};
	}
}

/**
 * 生成等待结束文案。
 * @param outcome 结束原因
 * @param subject 等待对象描述
 * @param ladder 可选阶梯信息（超时时说明已等待时长与下次额度）
 * @returns 文案
 */
export function formatWaitOutcome(
	outcome: WaitOutcome,
	subject?: string,
	ladder?: WaitElapsedInfo,
): string {
	const target = subject ? ` for ${subject}` : '';
	switch (outcome) {
		case 'completed':
			return `wait finished${target}`;
		case 'message':
			return `a new message arrived${target}; the wait was interrupted`;
		case 'timeout':
			if (ladder) {
				return `${formatWaitElapsedReport({
					what: `wait limit reached${target}`,
					waitedMs: ladder.waitedMs,
					rung: ladder.rung,
				})} The work may still be running.`;
			}
			return `wait limit reached${target}; the work may still be running`;
		case 'aborted':
			return `the wait was aborted${target}`;
		default:
			return `wait finished${target}`;
	}
}

/**
 * 等待内核：轮询判定条件直到满足或超时。
 *
 * @param options 等待选项
 * @returns 等待结果
 */
export async function runWaitKernel(options: {
	/** 等待上限（毫秒） */
	limitMs: number;
	/** 判定是否已完成（返回 true 表示已就绪） */
	isReady: () => boolean;
	/** 是否收到消息（消息打断等待） */
	hasMessage?: () => boolean;
	/** 中止信号 */
	signal?: AbortSignal;
	/** 轮询间隔（毫秒） */
	pollIntervalMs?: number;
	/** 等待对象描述 */
	subject?: string;
	/** 本次等待所在阶梯级别（用于超时文案） */
	rung?: number;
}): Promise<WaitResult> {
	const started = Date.now();
	const pollInterval = options.pollIntervalMs ?? 50;
	for (;;) {
		if (options.isReady()) {
			return {
				outcome: 'completed',
				text: formatWaitOutcome('completed', options.subject),
				elapsedMs: Date.now() - started,
			};
		}
		if (options.signal?.aborted) {
			return {
				outcome: 'aborted',
				text: formatWaitOutcome('aborted', options.subject),
				elapsedMs: Date.now() - started,
			};
		}
		if (options.hasMessage?.()) {
			return {
				outcome: 'message',
				text: formatWaitOutcome('message', options.subject),
				elapsedMs: Date.now() - started,
			};
		}
		const elapsedMs = Date.now() - started;
		if (elapsedMs >= options.limitMs) {
			return {
				outcome: 'timeout',
				text: formatWaitOutcome('timeout', options.subject, {
					waitedMs: elapsedMs,
					rung: options.rung ?? 0,
				}),
				elapsedMs,
			};
		}
		await new Promise((resolve) => setTimeout(resolve, pollInterval));
	}
}
