/**
 * lspWatchRetry — 文件监听重建调度。
 *
 * watcher 异常后按固定延迟重建；连续启动失败达到上限时停止，避免反复失败。
 */

/** 重建调度选项 */
export interface LspWatchRetryOptions {
	/** 重建延迟（毫秒，默认 1000） */
	delayMs?: number;
	/** 最大连续重建次数（默认 3） */
	maxRetries?: number;
	/** 触发重建回调 */
	retry: () => void;
	/** 降级日志 */
	log?: (message: string) => void;
}

/** 单根重建状态 */
interface RetryState {
	/** 连续尝试次数 */
	attempts: number;
	/** 待执行定时器 */
	timer: NodeJS.Timeout | null;
}

/** 文件监听重建调度器 */
export class LspWatchRetry {
	/** 选项 */
	private readonly options: LspWatchRetryOptions;
	/** 各根重建状态 */
	private readonly states = new Map<string, RetryState>();

	constructor(options: LspWatchRetryOptions) {
		this.options = options;
	}

	/** 是否有待执行的重建 */
	pending(root: string): boolean {
		return (this.states.get(root)?.timer ?? null) !== null;
	}

	/** 监听建立成功后清除该根的重建状态 */
	reset(root: string): void {
		this.states.delete(root);
	}

	/** 调度一次重建；达到上限后记录并停止 */
	schedule(root: string): void {
		const state = this.states.get(root) ?? { attempts: 0, timer: null };
		if (state.timer) {
			return;
		}
		if (state.attempts >= (this.options.maxRetries ?? 3)) {
			this.options.log?.(`[lsp-watched-files] ${root} 监听重建次数耗尽，停止监听`);
			return;
		}
		state.attempts += 1;
		state.timer = setTimeout(() => {
			state.timer = null;
			this.options.retry();
		}, this.options.delayMs ?? 1000);
		this.states.set(root, state);
	}

	/** 取消全部待执行重建并清空状态 */
	cancelAll(): void {
		for (const state of this.states.values()) {
			if (state.timer) {
				clearTimeout(state.timer);
			}
		}
		this.states.clear();
	}
}
