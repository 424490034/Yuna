/**
 * sseEventBatcher — SSE 事件批量写出器。
 *
 * 高频命中逐条 write 会产生万级物理写，这里把序列化块按固定时间窗（默认 12ms，
 * 落在 8-16ms 区间）合并为一次 write；当 write 返回 false 时进入背压暂停，
 * 待 drain 后继续批量写出。终态 finish 强制把剩余队列一次写出，保证 done 前不丢事件。
 */

/** 写出目标（ServerResponse 语义子集，便于单测注入） */
export interface SseWriteSink {
	/** 写出一个数据块；返回 false 表示底层背压 */
	write(chunk: string): boolean;
	/** 注册 drain 监听（背压解除后回调一次） */
	onDrain(listener: () => void): void;
}

/** 批量写出器选项 */
export interface SseEventBatcherOptions {
	/** 批量窗口毫秒（默认 12，建议落在 8-16） */
	batchMs?: number;
	/** 定时器注入（缺省 setTimeout；返回句柄类型不透明） */
	setTimer?: (callback: () => void, ms: number) => unknown;
	/** 定时器清理注入（缺省 clearTimeout） */
	clearTimer?: (handle: unknown) => void;
}

/** 批量写出器句柄 */
export interface SseEventBatcher {
	/** 入队一个已序列化块（同一时间窗内合并写出） */
	push(chunk: string): void;
	/** 立即写出当前队列（取消已排定的定时器） */
	flush(): void;
	/** 当前待写块数（观测用） */
	pending(): number;
	/** 终态收口：停止定时器并强制写出剩余队列 */
	finish(): void;
	/** 物理写出次数（观测批量效果用） */
	writeCount(): number;
}

/** 默认批量窗口（毫秒） */
const DEFAULT_BATCH_MS = 12;

/**
 * 创建 SSE 批量写出器。
 * @param sink 物理写出目标
 * @param options 批量窗口与定时器注入
 */
export function createSseEventBatcher(sink: SseWriteSink, options: SseEventBatcherOptions = {}): SseEventBatcher {
	const batchMs = options.batchMs && options.batchMs > 0 ? options.batchMs : DEFAULT_BATCH_MS;
	const setTimer = options.setTimer ?? ((callback: () => void, ms: number) => setTimeout(callback, ms));
	const clearTimer = options.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));

	/** 待写队列（已序列化块） */
	let queue: string[] = [];
	/** 已排定的定时器句柄（null = 未排定） */
	let timer: unknown = null;
	/** 背压暂停标记（true 时只入队不写） */
	let paused = false;
	/** 终态标记（true 后忽略新入队） */
	let finished = false;
	/** 物理写出次数 */
	let writes = 0;

	/** 清掉已排定的定时器 */
	const clearScheduled = (): void => {
		if (timer !== null) {
			clearTimer(timer);
			timer = null;
		}
	};

	/** 排定一次批量写出（暂停/已完成/已排定/空队列时跳过） */
	const scheduleFlush = (): void => {
		if (finished || paused || timer !== null || queue.length === 0) {
			return;
		}
		timer = setTimer(() => {
			timer = null;
			drainQueue();
		}, batchMs);
	};

	/** 把当前队列合并为一次 write；背压时暂停并等待 drain */
	const drainQueue = (): void => {
		if (paused || queue.length === 0) {
			return;
		}
		const chunk = queue.join('');
		queue = [];
		writes += 1;
		const accepted = sink.write(chunk);
		if (!accepted) {
			paused = true;
			sink.onDrain(() => {
				paused = false;
				scheduleFlush();
			});
		}
	};

	return {
		push(chunk: string): void {
			if (finished || !chunk) {
				return;
			}
			queue.push(chunk);
			scheduleFlush();
		},
		flush(): void {
			clearScheduled();
			drainQueue();
		},
		pending(): number {
			return queue.length;
		},
		finish(): void {
			finished = true;
			clearScheduled();
			if (queue.length === 0) {
				return;
			}
			// info 终态必须落盘：忽略背压返回值，剩余事件一次写出后交由调用方 end
			const chunk = queue.join('');
			queue = [];
			writes += 1;
			sink.write(chunk);
		},
		writeCount(): number {
			return writes;
		},
	};
}
