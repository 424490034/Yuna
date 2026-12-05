/**
 * notifyRateLimitCore —— daemon 通知限流合并内核。
 *
 * 以「目标 + 文本」为键，在时间窗口内把重复通知合并计数：
 * 首次通知与错误通知立即放行；同键重复累计，达到阈值只发一条并携带真实合并数；
 * 窗口到期结算剩余计数并清理状态，避免键表长期驻留造成内存泄漏。
 */

import type { NotifyScheduler, NotifyTimerHandle } from '../../../chat/asyncNotifyCore';

/** 默认合并窗口（毫秒） */
export const NOTIFY_RATE_WINDOW_MS = 1_000;

/** 默认合并阈值：同键重复达到该数量即汇总为一条 */
export const NOTIFY_RATE_THRESHOLD = 5;

/** 限流输入 */
export interface NotifyRateLimitInput<TMeta> {
	/** 目标标识（不同目标互不吞并） */
	target: string;
	/** 通知文本（不同文本互不吞并） */
	text: string;
	/** 是否错误通知（错误始终放行，不参与合并） */
	error: boolean;
	/** 随通知透传的元数据 */
	meta: TMeta;
}

/** 限流汇总输出 */
export interface NotifyRateLimitEmission<TMeta> {
	/** 目标标识 */
	target: string;
	/** 通知文本 */
	text: string;
	/** 本次汇总代表的真实重复次数 */
	count: number;
	/** 是否错误通知 */
	error: boolean;
	/** 元数据（取该窗口最后一次） */
	meta: TMeta;
}

/** 汇总输出回调 */
export type NotifyRateLimitHandler<TMeta> = (emission: NotifyRateLimitEmission<TMeta>) => void;

/** 限流选项 */
export interface NotifyRateLimiterOptions {
	/** 合并窗口（毫秒） */
	windowMs?: number;
	/** 合并阈值 */
	threshold?: number;
	/** 定时器注入（测试用） */
	scheduler?: NotifyScheduler;
}

/** 活动键状态 */
interface RateEntry<TMeta> {
	/** 目标标识 */
	target: string;
	/** 通知文本 */
	text: string;
	/** 当前窗口已累计的重复次数（不含已放行的首次） */
	pending: number;
	/** 元数据（取最后一次） */
	meta: TMeta;
	/** 窗口到期定时器 */
	timer: NotifyTimerHandle;
}

/** 默认真实定时器 */
const DEFAULT_SCHEDULER: NotifyScheduler = {
	schedule(run: () => void, ms: number): NotifyTimerHandle {
		const timer = setTimeout(run, ms);
		timer.unref?.();
		return { cancel: () => clearTimeout(timer) };
	},
};

/**
 * 生成目标与文本的联合键。
 * @param target 目标标识
 * @param text 通知文本
 * @returns 联合键
 */
function keyOf(target: string, text: string): string {
	return `${target}\u0000${text}`;
}

/** 按目标 + 文本在窗口内合并通知 */
export class NotifyRateLimiter<TMeta> {
	/** 活动键表 */
	readonly #entries = new Map<string, RateEntry<TMeta>>();

	/** 汇总输出 */
	readonly #handler: NotifyRateLimitHandler<TMeta>;

	/** 合并窗口 */
	readonly #windowMs: number;

	/** 合并阈值 */
	readonly #threshold: number;

	/** 定时器 */
	readonly #scheduler: NotifyScheduler;

	/**
	 * @param handler 汇总输出
	 * @param options 限流选项
	 */
	constructor(handler: NotifyRateLimitHandler<TMeta>, options: NotifyRateLimiterOptions = {}) {
		this.#handler = handler;
		this.#windowMs = options.windowMs ?? NOTIFY_RATE_WINDOW_MS;
		this.#threshold = Math.max(1, options.threshold ?? NOTIFY_RATE_THRESHOLD);
		this.#scheduler = options.scheduler ?? DEFAULT_SCHEDULER;
	}

	/** 当前活动键数量（供清理断言） */
	get size(): number {
		return this.#entries.size;
	}

	/**
	 * 受理一条通知。
	 * @param input 通知输入
	 * @returns true 表示调用方应立即发送；false 表示已并入窗口计数
	 */
	admit(input: NotifyRateLimitInput<TMeta>): boolean {
		// 错误通知始终立即放行，不进入窗口计数
		if (input.error) return true;
		const key = keyOf(input.target, input.text);
		const entry = this.#entries.get(key);
		if (!entry) {
			const timer = this.#scheduler.schedule(() => this.#expire(key), this.#windowMs);
			this.#entries.set(key, {
				target: input.target,
				text: input.text,
				pending: 0,
				meta: input.meta,
				timer,
			});
			// 首次通知立即放行
			return true;
		}
		entry.meta = input.meta;
		entry.pending += 1;
		// 同键重复达到阈值时只汇总一条，并携带真实合并数
		if (entry.pending >= this.#threshold) {
			const count = entry.pending;
			entry.pending = 0;
			this.#emit(entry.target, entry.text, count, entry.meta);
		}
		return false;
	}

	/** 清理全部窗口并停止定时器 */
	dispose(): void {
		for (const entry of this.#entries.values()) entry.timer.cancel();
		this.#entries.clear();
	}

	/**
	 * 窗口到期：结算剩余重复并移除键。
	 * @param key 联合键
	 */
	#expire(key: string): void {
		const entry = this.#entries.get(key);
		if (!entry) return;
		this.#entries.delete(key);
		if (entry.pending > 0) this.#emit(entry.target, entry.text, entry.pending, entry.meta);
	}

	/**
	 * 安全触发输出回调，单次异常不改变限流状态。
	 * @param target 目标标识
	 * @param text 通知文本
	 * @param count 合并数
	 * @param meta 元数据
	 */
	#emit(target: string, text: string, count: number, meta: TMeta): void {
		try {
			this.#handler({ target, text, count, error: false, meta });
		} catch {
			// 汇总输出异常不影响后续窗口计数。
		}
	}
}
