/**
 * lspWarmCore — LSP 语言服务预热状态纯核心（无 IO、无定时器、可注入时钟）。
 *
 * 状态机语义：
 * - 预热仅覆盖「worker 启动 + tsconfig/LanguageService 初始化」，不构建 program（重活仍留给首查懒加载）
 * - 预热窗口（默认 5s）：窗口内重复触发被拒（单飞）；超时视为未热，允许重新触发（懒加载兜底）
 * - 失败退避（默认 3min）：坏环境不每轮反复重试
 */

/** 预热状态视图 */
export type LspWarmStatus = 'cold' | 'warming' | 'ready' | 'failed';

export interface LspWarmTracker {
	/** 是否应发起预热：cold / 失败退避已过 / 上次预热已超时；通过则置为 warming 并返回 true */
	beginWarm(root: string): boolean;
	/** 预热结束：成功 → ready；失败 → failed 并进入退避 */
	settleWarm(root: string, ok: boolean): void;
	/** 是否处于预热窗口内（warming 且未超时）——agent 诊断快速弱提示的判定依据 */
	isWarming(root: string): boolean;
	/** 当前预热状态（观测/测试） */
	status(root: string): LspWarmStatus;
	/** worker 退出/回收后重置（下次触发重新预热） */
	reset(): void;
}

export interface LspWarmTrackerOptions {
	/** 计时源（测试注入；默认 Date.now） */
	now?: () => number;
	/** 预热窗口（毫秒；超时视为未热，允许重新触发；默认 5000） */
	warmupTimeoutMs?: number;
	/** 失败退避（毫秒；默认 180000） */
	failureBackoffMs?: number;
}

/** 预热窗口默认值（窗口内单飞；超时视为未热可重触发） */
const DEFAULT_WARMUP_TIMEOUT_MS = 5_000;

/** 失败退避默认值（预热失败后 3 分钟内不再重试） */
const DEFAULT_FAILURE_BACKOFF_MS = 3 * 60 * 1000;

/** 单根预热状态记录 */
interface LspWarmState {
	status: 'warming' | 'ready' | 'failed';
	/** 进入当前状态的时间（warming 用于超时判定） */
	at: number;
	/** failed 状态的退避截止时间 */
	until: number;
}

/** 归一化根键（斜杠/尾斜杠等价同键） */
function normalizeWarmRoot(root: string): string {
	return root.replace(/\\/g, '/').replace(/\/+$/, '');
}

/**
 * 创建预热状态追踪器：单飞、超时重触发、失败退避、全局重置
 */
export function createLspWarmTracker(options?: LspWarmTrackerOptions): LspWarmTracker {
	const now = options?.now ?? Date.now;
	const warmupTimeoutMs = options?.warmupTimeoutMs ?? DEFAULT_WARMUP_TIMEOUT_MS;
	const failureBackoffMs = options?.failureBackoffMs ?? DEFAULT_FAILURE_BACKOFF_MS;
	const states = new Map<string, LspWarmState>();

	return {
		beginWarm(root: string): boolean {
			const key = normalizeWarmRoot(root);
			const state = states.get(key);
			if (state) {
				// info 已就绪不重触
				if (state.status === 'ready') {
					return false;
				}
				// info 窗口内单飞：仅超时后才允许重新触发
				if (state.status === 'warming' && now() - state.at < warmupTimeoutMs) {
					return false;
				}
				// info 失败退避中不重触
				if (state.status === 'failed' && now() < state.until) {
					return false;
				}
			}
			states.set(key, { status: 'warming', at: now(), until: 0 });
			return true;
		},

		settleWarm(root: string, ok: boolean): void {
			const key = normalizeWarmRoot(root);
			const state = states.get(key);
			if (!state || state.status !== 'warming') {
				return;
			}
			const settledAt = now();
			states.set(key, {
				status: ok ? 'ready' : 'failed',
				at: settledAt,
				until: ok ? 0 : settledAt + failureBackoffMs,
			});
		},

		isWarming(root: string): boolean {
			const state = states.get(normalizeWarmRoot(root));
			return Boolean(state && state.status === 'warming' && now() - state.at < warmupTimeoutMs);
		},

		status(root: string): LspWarmStatus {
			return states.get(normalizeWarmRoot(root))?.status ?? 'cold';
		},

		reset(): void {
			states.clear();
		},
	};
}
