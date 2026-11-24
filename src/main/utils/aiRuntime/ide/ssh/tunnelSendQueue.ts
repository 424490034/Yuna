/**
 * 隧道发送端有界背压队列。
 *
 * 口径：
 * - 队列按字节与帧计数有界，写满时 send 返回 false，调用方等待 drained 后重试，绝不丢数据；
 * - 控制帧走独立高优先通道，排空时先于数据帧写入；
 * - 大 payload 按帧上限切片，保持片内顺序；
 * - 支持 pause/resume、close（优雅释放等待者）与 cancel（清空并以错误释放等待者）。
 */

/** 隧道发送帧优先级 */
export type TunnelFramePriority = 'control' | 'data';

/** 底层可写汇（便于单测注入；Node Writable 可直接适配） */
export interface TunnelWriteSink {
	/** 写入一片；返回 false 表示底层缓冲已满 */
	write(chunk: Buffer): boolean;
	/** 订阅底层可写（drain），返回取消订阅函数 */
	onDrain(listener: () => void): () => void;
	/** 底层是否已销毁 */
	readonly destroyed?: boolean;
}

/** 队列构造参数 */
export interface TunnelSendQueueOptions {
	/** 底层可写汇 */
	sink: TunnelWriteSink;
	/** 排队字节上限（缺省 1 MiB） */
	maxQueuedBytes?: number;
	/** 单帧分片上限（缺省 64 KiB） */
	maxFrameBytes?: number;
}

/** 隧道发送队列 */
export interface TunnelSendQueue {
	/** 入队一帧；返回 false 表示未接受，需等待 drained 后重试 */
	send(priority: TunnelFramePriority, payload: string | Uint8Array): boolean;
	/** 等待队列排空且底层不阻塞 */
	drained(): Promise<void>;
	/** 暂停向底层写入（帧保留在队列） */
	pause(): void;
	/** 恢复写入 */
	resume(): void;
	/** 优雅关闭：释放等待者并尽力排空剩余帧 */
	close(): void;
	/** 取消：清空队列并以错误释放等待者 */
	cancel(error: Error): void;
	/** 当前排队字节数 */
	readonly queuedBytes: number;
	/** 当前排队帧数 */
	readonly queuedFrames: number;
	/** 是否已关闭（含关闭中） */
	readonly closed: boolean;
}

/** 队列生命周期状态 */
type QueueState = 'open' | 'closing' | 'closed';

/** drained 等待者 */
interface DrainWaiter {
	resolve: () => void;
	reject: (error: Error) => void;
}

/** 缺省排队字节上限 */
const DEFAULT_MAX_QUEUED_BYTES = 1024 * 1024;

/** 缺省单帧分片上限 */
const DEFAULT_MAX_FRAME_BYTES = 64 * 1024;

/** 归一化上限（非法值回退缺省，且不小于 1） */
function normalizeLimit(value: number | undefined, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;
}

/** 载荷转 Buffer（字符串按 UTF-8） */
function toBuffer(payload: string | Uint8Array): Buffer {
	if (typeof payload === 'string') {
		return Buffer.from(payload, 'utf8');
	}
	return Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
}

/** 按帧上限切片（片内顺序不变） */
function splitFrame(buffer: Buffer, maxFrameBytes: number): Buffer[] {
	if (buffer.length <= maxFrameBytes) {
		return [buffer];
	}
	const frames: Buffer[] = [];
	for (let offset = 0; offset < buffer.length; offset += maxFrameBytes) {
		frames.push(Buffer.from(buffer.subarray(offset, offset + maxFrameBytes)));
	}
	return frames;
}

/** 任意异常归一化为 Error */
function toError(error: unknown): Error {
	return error instanceof Error ? error : new Error(String(error));
}

/**
 * 创建隧道发送队列。
 * @param options 队列参数
 * @returns 队列实例
 */
export function createTunnelSendQueue(options: TunnelSendQueueOptions): TunnelSendQueue {
	const { sink } = options;
	const maxQueuedBytes = normalizeLimit(options.maxQueuedBytes, DEFAULT_MAX_QUEUED_BYTES);
	const maxFrameBytes = normalizeLimit(options.maxFrameBytes, DEFAULT_MAX_FRAME_BYTES);
	// info 控制帧仅受硬上限约束：数据队列写满时仍可优先入队
	const controlHardCapBytes = maxQueuedBytes * 2;

	const controlFrames: Buffer[] = [];
	const dataFrames: Buffer[] = [];
	let queuedBytes = 0;
	let state: QueueState = 'open';
	let paused = false;
	let blocked = false;
	let scheduled = false;
	let drainRegistered = false;
	let removeDrain: (() => void) | null = null;
	let cancelError: Error | null = null;
	let waiters: DrainWaiter[] = [];

	/** 当前排队帧数 */
	function queuedFrames(): number {
		return controlFrames.length + dataFrames.length;
	}

	/** 解除底层 drain 监听 */
	function clearDrain(): void {
		if (removeDrain) {
			removeDrain();
			removeDrain = null;
		}
		drainRegistered = false;
	}

	/** 以完成释放全部等待者 */
	function resolveWaiters(): void {
		const pending = waiters;
		waiters = [];
		for (const waiter of pending) {
			waiter.resolve();
		}
	}

	/** 以错误释放全部等待者 */
	function rejectWaiters(error: Error): void {
		const pending = waiters;
		waiters = [];
		for (const waiter of pending) {
			waiter.reject(error);
		}
	}

	/** 注册底层 drain 回调解锁 */
	function registerDrain(): void {
		if (drainRegistered) {
			return;
		}
		drainRegistered = true;
		removeDrain = sink.onDrain(() => {
			drainRegistered = false;
			removeDrain = null;
			blocked = false;
			scheduleFlush();
		});
	}

	/** 安排一次异步刷新（避免写路径重入） */
	function scheduleFlush(): void {
		if (scheduled || paused || state === 'closed' || blocked) {
			return;
		}
		scheduled = true;
		setImmediate(() => {
			scheduled = false;
			flush();
		});
	}

	/** 刷新队列：控制帧优先，其次数据帧 */
	function flush(): void {
		if (paused || blocked || state === 'closed') {
			return;
		}
		while (!blocked) {
			const frame = controlFrames.shift() ?? dataFrames.shift();
			if (!frame) {
				break;
			}
			try {
				const accepted = sink.write(frame);
				queuedBytes -= frame.length;
				// info 返回 false 表示底层已满，本片已进入底层缓冲，停止继续写入
				if (!accepted) {
					blocked = true;
					registerDrain();
					break;
				}
			} catch (error) {
				queuedBytes -= frame.length;
				cancel(toError(error));
				return;
			}
		}
		if (queuedFrames() === 0 && !blocked) {
			if (state === 'closing') {
				state = 'closed';
			}
			resolveWaiters();
		}
	}

	/** 入队一帧 */
	function send(priority: TunnelFramePriority, payload: string | Uint8Array): boolean {
		if (state !== 'open') {
			return false;
		}
		const buffer = toBuffer(payload);
		if (buffer.length === 0) {
			return true;
		}
		// info 队列为空时允许超限单帧入队，避免大 payload 永久被拒
		if (queuedFrames() > 0) {
			const cap = priority === 'control' ? controlHardCapBytes : maxQueuedBytes;
			if (queuedBytes + buffer.length > cap) {
				return false;
			}
		}
		const target = priority === 'control' ? controlFrames : dataFrames;
		for (const frame of splitFrame(buffer, maxFrameBytes)) {
			target.push(frame);
		}
		queuedBytes += buffer.length;
		scheduleFlush();
		return true;
	}

	/** 等待排空 */
	function drained(): Promise<void> {
		if (state === 'closed') {
			return cancelError ? Promise.reject(cancelError) : Promise.resolve();
		}
		if (queuedFrames() === 0 && !blocked) {
			if (state === 'closing') {
				state = 'closed';
			}
			return Promise.resolve();
		}
		return new Promise<void>((resolve, reject) => {
			waiters.push({ resolve, reject });
		});
	}

	/** 优雅关闭 */
	function close(): void {
		if (state !== 'open') {
			return;
		}
		state = 'closing';
		// info 立即释放等待者：关闭后不再接受新帧
		resolveWaiters();
		if (queuedFrames() === 0 && !blocked) {
			state = 'closed';
			return;
		}
		scheduleFlush();
	}

	/** 取消并清空 */
	function cancel(error: Error): void {
		if (state === 'closed') {
			return;
		}
		state = 'closed';
		cancelError = error;
		controlFrames.length = 0;
		dataFrames.length = 0;
		queuedBytes = 0;
		blocked = false;
		clearDrain();
		rejectWaiters(error);
	}

	return {
		send,
		drained,
		pause(): void {
			paused = true;
		},
		resume(): void {
			if (!paused) {
				return;
			}
			paused = false;
			scheduleFlush();
		},
		close,
		cancel,
		get queuedBytes(): number {
			return queuedBytes;
		},
		get queuedFrames(): number {
			return queuedFrames();
		},
		get closed(): boolean {
			return state !== 'open';
		},
	};
}
