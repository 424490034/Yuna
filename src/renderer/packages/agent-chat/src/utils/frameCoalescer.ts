/** 帧合并器：把合帧窗口内的多次触发合并为一次执行（事件驱动刷新用）。 */

/** 合帧执行器接口 */
export interface FrameCoalescer {
	/** 请求一次执行（窗口内重复请求只保留最后一次合并结果） */
	schedule: () => void;
	/** 立即执行挂起的请求（无挂起则 no-op） */
	flush: () => void;
	/** 清理挂起的定时器 */
	dispose: () => void;
	/** 是否存在待执行请求 */
	isPending: () => boolean;
}

/** 合帧执行器构造入参 */
export interface FrameCoalescerOptions {
	/** 合帧窗口（毫秒） */
	delayMs: number;
	/** 到帧执行函数 */
	run: () => void;
}

/**
 * 创建帧合并器：
 * 窗口内多次 schedule 只会在窗口结束时执行一次 run，窗口结束后的下一次 schedule 重新开窗。
 * @param options 合帧窗口与执行函数
 * @returns 合帧执行器
 */
export function createFrameCoalescer(options: FrameCoalescerOptions): FrameCoalescer {
	const { delayMs, run } = options;
	/** 挂起的合帧定时器 */
	let timer: ReturnType<typeof setTimeout> | null = null;

	/** 清理挂起定时器 */
	const dispose = (): void => {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
	};

	/** 立即执行挂起请求 */
	const flush = (): void => {
		if (timer === null) {
			return;
		}
		dispose();
		run();
	};

	/** 请求一次合帧执行 */
	const schedule = (): void => {
		if (timer !== null) {
			return;
		}
		timer = setTimeout(() => {
			timer = null;
			run();
		}, Math.max(0, delayMs));
	};

	return { schedule, flush, dispose, isPending: () => timer !== null };
}
