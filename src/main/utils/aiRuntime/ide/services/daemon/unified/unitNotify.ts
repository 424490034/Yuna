/**
 * unitNotify —— 把进程输出按匹配行归并成服务通知批次。
 *
 * 复用异步通知句柄的批窗、行数上限与突发额度语义；批次只向订阅方投递，
 * 不参与普通输出隧道，保证两类投递互不影响。
 */

import {
	compileNotifyPattern,
	NotifyLineSource,
	OutputNotifier,
	type NotifyBatch,
	type NotifyScheduler,
} from '../../../chat/asyncNotifyCore';

/**
 * 判定通知文本是否属于关键错误。
 * 错误通知不参与合并限流，保证关键错误始终逐条送达。
 * @param text 通知文本
 * @returns 是否为关键错误
 */
export function isCriticalNotifyLine(text: string): boolean {
	return /\b(error|fatal|panic|exception|fail(?:ed|ure)?)\b/i.test(text);
}

/** 通知通道构造选项 */
export interface UnitNotifyChannelOptions {
	/** notify 匹配表达式原文 */
	pattern: string;
	/** 批次投递回调 */
	emit(batch: NotifyBatch): void;
	/** 定时器注入（测试用） */
	scheduler?: NotifyScheduler;
	/** 时钟注入（测试用） */
	now?: () => number;
}

/** 单位 notify 通道：行缓冲 + 批次合并 + 命中突发额度后停止 */
export class UnitNotifyChannel {
	/** 底层通知句柄 */
	readonly #notifier: OutputNotifier;

	/** 行缓冲源 */
	readonly #source = new NotifyLineSource();

	/** 是否已因命中突发额度停止 */
	#stopped = false;

	/**
	 * @param options 通道选项
	 */
	constructor(options: UnitNotifyChannelOptions) {
		const pattern = compileNotifyPattern(options.pattern);
		this.#notifier = new OutputNotifier(
			pattern,
			this.#source,
			(batch) => {
				this.#stopped = batch.stopped;
				options.emit(batch);
			},
			{
				refill: false,
				scheduler: options.scheduler,
				now: options.now,
			},
		);
	}

	/**
	 * 追加一段进程输出并尝试归并批次。
	 * @param text 输出片段
	 */
	push(text: string): void {
		if (this.#stopped) return;
		this.#source.append(text);
		this.#notifier.poll();
	}

	/** 结算：补发未满批窗的剩余段并停止后续投递 */
	finish(): void {
		if (this.#stopped) return;
		this.#notifier.finish();
		this.#stopped = true;
	}

	/** 丢弃未投递的剩余段并停止 */
	dispose(): void {
		this.#notifier.stop();
		this.#stopped = true;
	}
}
