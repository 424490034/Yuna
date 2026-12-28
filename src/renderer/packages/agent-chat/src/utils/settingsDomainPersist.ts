/**
 * 设置域延迟落盘调度器：按域分桶合并高频变更，统一在静止窗口后写出。
 * 关闭设置页或卸载时立即 flush，避免合并窗口内丢值。
 */

/** 单个设置域的待落盘内容 */
export type SettingsDomainPayload = Record<string, unknown>;

/** 设置域落盘调度器 */
export interface SettingsDomainPersistScheduler {
	/** 记录一次域变更（同域后续变更覆盖前值并重置合并窗口） */
	schedule: (domain: string, payload: SettingsDomainPayload) => void;
	/** 立即写出全部待落盘域（指定域时只写该域） */
	flush: (domain?: string) => void;
	/** 清理计时器并写出剩余内容（卸载兜底） */
	dispose: () => void;
}

/** 调度器依赖（测试可注入计时器） */
export interface SettingsDomainPersistOptions {
	/** 实际写出函数（settings:set） */
	write: (payload: SettingsDomainPayload) => void;
	/** 合并窗口毫秒数（缺省 500ms） */
	delayMs?: number;
	/** 创建计时器（缺省全局 setTimeout） */
	setTimeoutFn?: typeof setTimeout;
	/** 清理计时器（缺省全局 clearTimeout） */
	clearTimeoutFn?: typeof clearTimeout;
}

/** 判定是否为可深度合并的普通对象 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 深度合并同域连续补丁（数组和标量按后写覆盖） */
function mergeDomainPayload(
	previous: SettingsDomainPayload,
	incoming: SettingsDomainPayload
): SettingsDomainPayload {
	const next: SettingsDomainPayload = { ...previous };
	for (const [key, value] of Object.entries(incoming)) {
		const oldValue = next[key];
		next[key] =
			isPlainRecord(oldValue) && isPlainRecord(value)
				? mergeDomainPayload(oldValue, value)
				: value;
	}
	return next;
}

/** 创建设置域落盘调度器 */
export function createSettingsDomainPersistScheduler(
	options: SettingsDomainPersistOptions,
): SettingsDomainPersistScheduler {
	// 合并窗口：静止这么久后写出，高频变更只保留最后一份
	const delayMs = options.delayMs ?? 500;
	// 创建/清理计时器（测试注入后不污染真实时钟）
	const setTimeoutFn = options.setTimeoutFn ?? setTimeout;
	const clearTimeoutFn = options.clearTimeoutFn ?? clearTimeout;
	// 各域计时器表
	const timers = new Map<string, ReturnType<typeof setTimeout>>();
	// 各域待写出内容
	const pending = new Map<string, SettingsDomainPayload>();
	// 写出函数
	const write = options.write;

	/** 立即写出指定域（无待写内容时只清计时器） */
	function flushDomain(domain: string): void {
		const timer = timers.get(domain);
		if (timer !== undefined) {
			clearTimeoutFn(timer);
			timers.delete(domain);
		}
		const payload = pending.get(domain);
		pending.delete(domain);
		if (payload) {
			write(payload);
		}
	}

	/** 记录域变更并重置该域合并窗口 */
	function schedule(domain: string, payload: SettingsDomainPayload): void {
		const previous = pending.get(domain);
		pending.set(domain, previous ? mergeDomainPayload(previous, payload) : payload);
		const prevTimer = timers.get(domain);
		if (prevTimer !== undefined) {
			clearTimeoutFn(prevTimer);
		}
		const timer = setTimeoutFn(() => {
			flushDomain(domain);
		}, delayMs);
		timers.set(domain, timer);
	}

	/** 立即写出全部待落盘域（快照键：写出过程可能触发新的 schedule） */
	function flush(domain?: string): void {
		if (domain !== undefined) {
			flushDomain(domain);
			return;
		}
		for (const key of [...timers.keys(), ...pending.keys()]) {
			flushDomain(key);
		}
	}

	/** 清理计时器并写出剩余内容 */
	function dispose(): void {
		flush();
		timers.clear();
		pending.clear();
	}

	return { schedule, flush, dispose };
}
