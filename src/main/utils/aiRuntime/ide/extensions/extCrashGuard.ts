/**
 * extCrashGuard — 按扩展分组的崩溃熔断守卫（纯逻辑，无宿主实现依赖）。
 *
 * 语义（design 第七节第 4 条）：窗口内崩溃达阈值即熔断（对应注册表状态 `crashed`），
 * 熔断后由调用方停用扩展并给出面板标注与手动重启入口；窗口外历史崩溃不累计。
 *
 * 分组理由：熔断计数必须按扩展独立维护 —— 若全局共用计数，则三个不同扩展各崩溃一次
 * 会把最后上报的那个误判为熔断，牵连无故障的扩展。
 */
import { createExtCrashBreaker } from './extCrashBreaker';
import type { ExtCrashBreaker, ExtCrashBreakerOptions } from './extCrashBreaker';

/** 按扩展分组的崩溃熔断守卫 */
export interface ExtCrashGuard {
	/** 记录某扩展的一次崩溃；返回记录后该扩展是否处于熔断态 */
	reportCrash(id: string): boolean;
	/** 某扩展是否已熔断（从未上报过的扩展为 false） */
	isTripped(id: string): boolean;
	/** 清空某扩展的计数与熔断态（手动重启时调用） */
	reset(id: string): void;
}

/** 创建熔断守卫（每个扩展各自持有一个熔断器，配置一致） */
export function createExtCrashGuard(options: ExtCrashBreakerOptions = {}): ExtCrashGuard {
	const breakers = new Map<string, ExtCrashBreaker>();

	/** 取（必要时创建）某扩展的熔断器 */
	function breakerFor(id: string): ExtCrashBreaker {
		let breaker = breakers.get(id);
		if (!breaker) {
			breaker = createExtCrashBreaker(options);
			breakers.set(id, breaker);
		}
		return breaker;
	}

	return {
		reportCrash(id: string): boolean {
			return breakerFor(id).recordCrash();
		},
		isTripped(id: string): boolean {
			return breakers.get(id)?.isTripped() ?? false;
		},
		reset(id: string): void {
			breakers.delete(id);
		},
	};
}
