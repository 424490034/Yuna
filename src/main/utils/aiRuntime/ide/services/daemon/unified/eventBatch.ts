/**
 * eventBatch — 守护进程事件发送队列。
 *
 * 同一微任务内到达的事件合并为一次写出，保持入队顺序；
 * 连接断开或切换隧道时清空队列，避免把控制事件写进原始隧道。
 */

/** 事件批次写出回调 */
export type EventBatchFlush<T> = (items: T[]) => void;

/** 事件批处理队列 */
export class EventBatchQueue<T> {
	readonly #flush: EventBatchFlush<T>;
	#items: T[] = [];
	#scheduled = false;

	constructor(flush: EventBatchFlush<T>) {
		this.#flush = flush;
	}

	/** 入队一个事件，首批事件调度微任务写出 */
	push(item: T): void {
		this.#items.push(item);
		if (this.#scheduled) return;
		this.#scheduled = true;
		queueMicrotask(() => this.#drain());
	}

	/** 立即写出当前批次 */
	flush(): void {
		this.#drain();
	}

	/** 丢弃尚未写出的事件 */
	clear(): void {
		this.#items = [];
	}

	/** 当前待写出事件数 */
	get size(): number {
		return this.#items.length;
	}

	/** 取出当前批次并写出 */
	#drain(): void {
		this.#scheduled = false;
		if (this.#items.length === 0) return;
		const items = this.#items;
		this.#items = [];
		this.#flush(items);
	}
}
