/**
 * extCrashBreaker — 扩展宿主崩溃熔断器（纯逻辑，无宿主实现依赖）。
 *
 * 语义（design 第七节第 4 条）：窗口内崩溃达阈值即熔断（对应状态 `crashed`），
 * 熔断后由调用方停用扩展并给出面板标注与手动重启入口；窗口外历史崩溃不累计。
 *
 * 说明：b2 路线下扩展宿主运行于渲染进程（Spike 结论 ③），
 * 故此处只保留与宿主位置无关的计数与熔断判定，宿主生命周期由渲染层运行时承担。
 */

/** 熔断器配置 */
export interface ExtCrashBreakerOptions {
	/** 统计窗口（毫秒），默认 60s */
	windowMs?: number;
	/** 窗口内触发熔断的崩溃次数，默认 3 */
	threshold?: number;
	/** 当前时间源（便于单测注入） */
	now?: () => number;
}

/** 崩溃熔断器 */
export interface ExtCrashBreaker {
	/** 记录一次崩溃；返回记录后是否处于熔断态 */
	recordCrash(): boolean;
	/** 是否已熔断 */
	isTripped(): boolean;
	/** 窗口内崩溃次数 */
	crashCount(): number;
	/** 清空计数与熔断态（手动重启时调用） */
	reset(): void;
}

/** 默认窗口 60s */
const DEFAULT_WINDOW_MS = 60_000;

/** 默认阈值 3 次 */
const DEFAULT_THRESHOLD = 3;

/** 创建崩溃熔断器 */
export function createExtCrashBreaker(options: ExtCrashBreakerOptions = {}): ExtCrashBreaker {
	const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
	const threshold = options.threshold ?? DEFAULT_THRESHOLD;
	const now = options.now ?? Date.now;
	let crashes: number[] = [];
	let tripped = false;

	/** 丢弃窗口外的时间戳，返回窗口内次数 */
	function prune(): number {
		const boundary = now() - windowMs;
		crashes = crashes.filter((timestamp) => timestamp > boundary);
		return crashes.length;
	}

	return {
		recordCrash(): boolean {
			prune();
			crashes.push(now());
			if (crashes.length >= threshold) {
				tripped = true;
			}
			return tripped;
		},
		isTripped(): boolean {
			return tripped;
		},
		crashCount(): number {
			return prune();
		},
		reset(): void {
			crashes = [];
			tripped = false;
		},
	};
}
