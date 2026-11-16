/**
 * waitKernelRun — 等待内核执行与幂等账本。
 *
 * 完成路径带结算窗口：首个目标结算后再收集一小段时间，近同时完成的其余目标
 * 并入同一结果。消息路径优先于任务结算，且不消费任务 id。
 */

import { formatWaitOutcome, type WaitOutcome } from './waitKernelFormat';

/** 首个任务结算后的收集窗口：近同时完成的其余结算并入同一次等待结果 */
export const WAIT_SETTLE_WINDOW_MS = 1_500;

/** 等消息时带回的消息视图（正文由会话层注入，不直接混入工具结果） */
export interface WaitMessageView {
	/** 消息 id（幂等去重键） */
	id: string;
	/** 发送方 agent id */
	from: string;
	/** 消息正文 */
	body: string;
	/** 发送时间戳 */
	ts: number;
}

/** 等待结束结果 */
export type WaitResult = {
	/** 结束原因 */
	outcome: WaitOutcome;
	/** 结束原因文案 */
	text: string;
	/** 实际等待时长（毫秒） */
	elapsedMs: number;
	/** 本次结算的任务 id（已按账本去重） */
	settledIds?: string[];
	/** 本次唤醒等待的消息（已按账本去重） */
	messages?: WaitMessageView[];
};

/**
 * 等待幂等账本：任务 id 与消息 id 各只消费一次。
 * 超时/中止不记账，重复等待不会重复上报同一结果。
 */
export class WaitLedger {
	/** 已消费任务 id */
	private readonly tasks = new Set<string>();

	/** 已消费消息 id */
	private readonly messages = new Set<string>();

	/**
	 * 消费任务 id：返回本次首次出现的 id。
	 * @param ids 候选任务 id
	 * @returns 未消费过的任务 id
	 */
	consumeTasks(ids: readonly string[]): string[] {
		const fresh: string[] = [];
		for (const id of ids) {
			if (this.tasks.has(id)) {
				continue;
			}
			this.tasks.add(id);
			fresh.push(id);
		}
		return fresh;
	}

	/**
	 * 消费消息：返回本次首次出现的消息。
	 * @param messages 候选消息
	 * @returns 未消费过的消息
	 */
	consumeMessages(messages: readonly WaitMessageView[]): WaitMessageView[] {
		const fresh: WaitMessageView[] = [];
		for (const message of messages) {
			if (this.messages.has(message.id)) {
				continue;
			}
			this.messages.add(message.id);
			fresh.push(message);
		}
		return fresh;
	}
}

/**
 * 可被中止信号即时打断的延时。
 * @param ms 延时（毫秒）
 * @param signal 中止信号
 * @returns 延时结束或信号中止时兑现
 */
function delayWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve) => {
		if (signal?.aborted || ms <= 0) {
			resolve();
			return;
		}
		let settled = false;
		let timer: ReturnType<typeof setTimeout> | undefined = undefined;
		const finish = (): void => {
			if (settled) {
				return;
			}
			settled = true;
			if (timer !== undefined) {
				clearTimeout(timer);
			}
			signal?.removeEventListener('abort', finish);
			resolve();
		};
		timer = setTimeout(finish, ms);
		signal?.addEventListener('abort', finish, { once: true });
	});
}

/**
 * 等待内核：轮询判定条件直到满足、消息到达、超时或中止。
 *
 * @param options 等待选项
 * @returns 等待结果
 */
export async function runWaitKernel(options: {
	/** 等待上限（毫秒） */
	limitMs: number;
	/** 判定是否已完成（返回 true 表示已就绪） */
	isReady: () => boolean;
	/** 读取当前已结算任务 id（完成时带回） */
	settledIds?: () => readonly string[];
	/** 取走待处理消息（消息结束等待并带回全部排队） */
	drainMessages?: () => readonly WaitMessageView[];
	/** 是否收到消息（消息打断等待） */
	hasMessage?: () => boolean;
	/** 中止信号 */
	signal?: AbortSignal;
	/** 轮询间隔（毫秒） */
	pollIntervalMs?: number;
	/** 首个目标结算后的收集窗口（毫秒；缺省不收集） */
	settleWindowMs?: number;
	/** 幂等账本（任务与消息各只上报一次） */
	ledger?: WaitLedger;
	/** 等待对象描述 */
	subject?: string;
	/** 本次等待所在阶梯级别（用于超时文案） */
	rung?: number;
	/** 下一次背靠背等待实际可获得的窗口（毫秒；用于超时文案） */
	nextWindowMs?: number;
}): Promise<WaitResult> {
	const started = Date.now();
	const pollInterval = options.pollIntervalMs ?? 50;
	const settleWindow = Math.max(0, options.settleWindowMs ?? 0);
	// info 读取已结算任务：此处不记账，只有完成返回时才消费，消息/中止路径不丢结果
	const readSettled = (): string[] => [...(options.settledIds?.() ?? [])];
	// info 读取排队消息：取走即消费（总线 drain 幂等），并统一并入账本
	const readMessages = (): WaitMessageView[] => {
		const drained = [...(options.drainMessages?.() ?? [])];
		return options.ledger ? options.ledger.consumeMessages(drained) : drained;
	};
	const buildMessageResult = (messages: WaitMessageView[]): WaitResult => ({
		outcome: 'message',
		text: formatWaitOutcome('message', options.subject),
		elapsedMs: Date.now() - started,
		...(messages.length > 0 ? { messages } : {}),
	});
	const buildAbortedResult = (): WaitResult => ({
		outcome: 'aborted',
		text: formatWaitOutcome('aborted', options.subject),
		elapsedMs: Date.now() - started,
	});
	for (;;) {
		if (options.signal?.aborted) {
			return buildAbortedResult();
		}
		const messages = readMessages();
		if (messages.length > 0) {
			return buildMessageResult(messages);
		}
		if (options.hasMessage?.()) {
			return buildMessageResult([]);
		}
		if (options.isReady()) {
			const settled = new Set(readSettled());
			const settleEnd = Date.now() + settleWindow;
			while (Date.now() < settleEnd) {
				if (options.signal?.aborted) {
					return buildAbortedResult();
				}
				const lateMessages = readMessages();
				if (lateMessages.length > 0) {
					return buildMessageResult(lateMessages);
				}
				// info 继续推进就绪判定，让窗口内新结算的目标并入同一结果
				options.isReady();
				for (const id of readSettled()) {
					settled.add(id);
				}
				await delayWithSignal(Math.min(pollInterval, settleEnd - Date.now()), options.signal);
			}
			const finalMessages = readMessages();
			if (finalMessages.length > 0) {
				return buildMessageResult(finalMessages);
			}
			for (const id of readSettled()) {
				settled.add(id);
			}
			const settledIds = options.ledger
				? options.ledger.consumeTasks([...settled])
				: [...settled];
			return {
				outcome: 'completed',
				text: formatWaitOutcome('completed', options.subject),
				elapsedMs: Date.now() - started,
				settledIds,
			};
		}
		const elapsedMs = Date.now() - started;
		if (elapsedMs >= options.limitMs) {
			return {
				outcome: 'timeout',
				text: formatWaitOutcome('timeout', options.subject, {
					waitedMs: elapsedMs,
					rung: options.rung ?? 0,
					...(options.nextWindowMs !== undefined
						? { nextWindowMs: options.nextWindowMs }
						: {}),
				}),
				elapsedMs,
			};
		}
		await delayWithSignal(pollInterval, options.signal);
	}
}
