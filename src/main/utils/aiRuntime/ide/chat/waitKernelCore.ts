/**
 * waitKernelCore — 等待内核（纯逻辑）。
 *
 * 等待的唤醒源集合：任务结算 / 服务结束 / 消息到达 / 等待上限 / 中止。
 * 后台任务等待与子 agent 等待共用本内核，避免两套等待语义分叉。
 */

/** 等待结束原因 */
export type WaitOutcome = 'completed' | 'message' | 'timeout' | 'aborted';

/** 等待上限缺省值（毫秒；30 分钟） */
export const WAIT_DEFAULT_LIMIT_MS = 30 * 60 * 1000;

/** 等待上限允许的最大值（毫秒） */
export const WAIT_MAX_LIMIT_MS = WAIT_DEFAULT_LIMIT_MS;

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
	/** 等待上限（毫秒）；缺省 30 分钟 */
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
 * 归一化等待上限：缺省 30 分钟，模型只能传更短的上限。
 * @param requested 模型请求的上限（毫秒）
 * @returns 生效上限（毫秒）
 */
export function resolveWaitLimit(requested?: number): number {
	if (typeof requested !== 'number' || !Number.isFinite(requested) || requested <= 0) {
		return WAIT_DEFAULT_LIMIT_MS;
	}
	return Math.min(Math.floor(requested), WAIT_MAX_LIMIT_MS);
}

/**
 * 生成等待结束文案。
 * @param outcome 结束原因
 * @param subject 等待对象描述
 * @returns 文案
 */
export function formatWaitOutcome(outcome: WaitOutcome, subject?: string): string {
	const target = subject ? ` for ${subject}` : '';
	switch (outcome) {
		case 'completed':
			return `wait finished${target}`;
		case 'message':
			return `a new message arrived${target}; the wait was interrupted`;
		case 'timeout':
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
		if (Date.now() - started >= options.limitMs) {
			return {
				outcome: 'timeout',
				text: formatWaitOutcome('timeout', options.subject),
				elapsedMs: Date.now() - started,
			};
		}
		await new Promise((resolve) => setTimeout(resolve, pollInterval));
	}
}
