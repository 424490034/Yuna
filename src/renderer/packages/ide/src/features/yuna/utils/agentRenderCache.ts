/**
 * 渲染 worker 客户端配套工具：有界 LRU 缓存、稳定输入哈希与串行并发队列。
 *
 * 三者均为纯逻辑，不依赖 Worker / DOM，便于单元测试固定并发上限与缓存淘汰行为。
 */

/** 有界 LRU 缓存：容量固定，命中刷新最近使用顺序，超限淘汰最旧条目 */
export class BoundedLruCache<V> {
	private readonly map = new Map<string, V>();

	/**
	 * @param capacity 最大条目数，必须为正整数
	 */
	constructor(private readonly capacity: number) {
		if (!Number.isInteger(capacity) || capacity <= 0) {
			throw new Error('BoundedLruCache capacity 必须为正整数');
		}
	}

	/** 命中并刷新最近使用顺序，未命中返回 undefined */
	get(key: string): V | undefined {
		if (!this.map.has(key)) return undefined;
		const value = this.map.get(key) as V;
		this.map.delete(key);
		this.map.set(key, value);
		return value;
	}

	/** 写入并淘汰超出容量的最旧条目 */
	set(key: string, value: V): void {
		if (this.map.has(key)) {
			this.map.delete(key);
		}
		this.map.set(key, value);
		while (this.map.size > this.capacity) {
			const oldest = this.map.keys().next();
			if (oldest.done) break;
			this.map.delete(oldest.value);
		}
	}

	/** 当前条目数 */
	get size(): number {
		return this.map.size;
	}

	/** 清空缓存 */
	clear(): void {
		this.map.clear();
	}
}

/**
 * 双 32 位 FNV-1a 哈希：对分段输入做稳定摘要，用于缓存键。
 * 额外带上总字符数，降低碰撞概率；碰撞只影响缓存命中准确性，不影响正确性路径。
 */
export function hashRenderKey(parts: readonly string[]): string {
	let primary = 0x811c9dc5;
	let secondary = 0x01000193;
	let total = 0;
	for (const part of parts) {
		total += part.length;
		for (let index = 0; index < part.length; index++) {
			const code = part.charCodeAt(index);
			primary ^= code;
			primary = Math.imul(primary, 0x01000193) >>> 0;
			secondary ^= (code + 0x9e3779b9) >>> 0;
			secondary = Math.imul(secondary, 0x85ebca6b) >>> 0;
		}
		// 分段分隔符，避免 ['ab','c'] 与 ['a','bc'] 摘要相同
		primary ^= 0x1f;
		primary = Math.imul(primary, 0x01000193) >>> 0;
		secondary ^= 0x1e;
		secondary = Math.imul(secondary, 0x85ebca6b) >>> 0;
	}
	return `${primary.toString(16)}:${secondary.toString(16)}:${total}`;
}

/** 串行队列接口：同一时刻只执行一个任务，排队超上限直接拒绝 */
export interface SerialQueue {
	run<T>(task: () => Promise<T>): Promise<T>;
}

/**
 * 创建串行队列，限制并发为 1。
 * @param maxQueue 最大排队数量，排队已满时新任务立即失败（调用方走回退）
 */
export function createSerialQueue(maxQueue: number): SerialQueue {
	let active = false;
	const waiting: Array<() => void> = [];

	const pump = (): void => {
		if (active) return;
		const next = waiting.shift();
		if (next) next();
	};

	return {
		run<T>(task: () => Promise<T>): Promise<T> {
			return new Promise<T>((resolve, reject) => {
				const execute = (): void => {
					active = true;
					let pending: Promise<T>;
					try {
						pending = task();
					} catch (error) {
						pending = Promise.reject(error);
					}
					pending.then(resolve, reject).finally(() => {
						active = false;
						pump();
					});
				};

				if (!active) {
					execute();
					return;
				}
				if (waiting.length >= maxQueue) {
					reject(new Error('渲染任务排队已满'));
					return;
				}
				waiting.push(execute);
			});
		},
	};
}
