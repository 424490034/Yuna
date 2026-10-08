/**
 * runOnceTask：单次延迟任务封装。
 * 提供 schedule / flush / cancel 语义，供 Windows 标记校正的轮询使用：
 * 立即执行（flush）与取消（cancel）是校正逻辑的关键能力。
 */

/** 单次延迟任务 */
export interface RunOnceTask {
	/** 安排一次执行（已安排时重新计时） */
	schedule(): void;
	/** 若已安排则立即同步执行并清除计时 */
	flush(): void;
	/** 取消已安排的执行 */
	cancel(): void;
	/** 当前是否已安排 */
	readonly isScheduled: boolean;
}

/** 创建单次延迟任务（fn 异常向上抛出，由调用方决定兜底） */
export function createRunOnceTask(fn: () => void, delayMs: number): RunOnceTask {
	let timer: ReturnType<typeof setTimeout> | undefined;

	/** 清除计时器 */
	const clear = (): void => {
		if (timer !== undefined) {
			clearTimeout(timer);
			timer = undefined;
		}
	};

	return {
		get isScheduled(): boolean {
			return timer !== undefined;
		},
		schedule(): void {
			clear();
			timer = setTimeout(() => {
				timer = undefined;
				fn();
			}, delayMs);
		},
		flush(): void {
			if (timer === undefined) {
				return;
			}
			clear();
			fn();
		},
		cancel(): void {
			clear();
		},
	};
}
