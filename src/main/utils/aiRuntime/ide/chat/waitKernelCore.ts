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
