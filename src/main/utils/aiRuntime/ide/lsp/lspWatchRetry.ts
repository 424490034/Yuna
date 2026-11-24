/**
 * lspWatchRetry — 文件监听重建调度。
 *
 * watcher 异常（含 ENOSPC 句柄超限）后按指数退避重建，延迟封顶；
 * 连续启动失败达到上限时停止，监听成功后重置计数，避免反复 spawn/重试风暴。
 */

/** 重建调度选项 */
export interface LspWatchRetryOptions {
	/** 首次重建延迟（毫秒，默认 1000） */
	delayMs?: number;
	/** 单次重建延迟上限（毫秒，默认 30000） */
	maxDelayMs?: number;
	/** 退避倍数（默认 2） */
	factor?: number;
	/** 最大连续重建次数（默认 3） */
	maxRetries?: number;
	/** 触发重建回调 */
	retry: () => void;
	/** 降级日志 */
	log?: (message: string) => void;
}

/** 首次重建默认延迟（毫秒） */
const DEFAULT_DELAY_MS = 1000;

/** 重建延迟默认上限（毫秒） */
const DEFAULT_MAX_DELAY_MS = 30_000;

/** 计算第 attempt 次重建的指数退避延迟（有上限） */
export function watchRetryDelay(attempt: number, baseMs: number, maxMs: number, factor = 2): number {
	const safeAttempt = Math.max(1, Math.floor(attempt));
	const safeBase = Math.max(0, baseMs);
	const ceiling = Math.max(safeBase, maxMs);
	return Math.min(ceiling, safeBase * Math.pow(Math.max(1, factor), safeAttempt - 1));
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

	/** 当前连续失败次数（测试与观测用） */
	attempts(root: string): number {
		return this.states.get(root)?.attempts ?? 0;
	}

	/** 监听建立成功后清除该根的重建状态 */
	reset(root: string): void {
		this.states.delete(root);
	}

	/** 调度一次重建；延迟指数增长并封顶，达到上限后记录并停止 */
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
		const delayMs = watchRetryDelay(
			state.attempts,
			this.options.delayMs ?? DEFAULT_DELAY_MS,
			this.options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS,
			this.options.factor,
		);
		state.timer = setTimeout(() => {
			state.timer = null;
			this.options.retry();
		}, delayMs);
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
