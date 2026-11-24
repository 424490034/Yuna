/**
 * daemonCacheCore — 守护进程客户端短期缓存（纯逻辑，便于单测）。
 *
 * 用于缓存凭据、端点等低频变化但每次请求都会触碰磁盘的数据：
 * 命中窗口内直接复用，过期或显式失效后重新解析；加载失败不写入缓存。
 */

/** 缓存项：`present` 区分「未缓存」与「值为 undefined」 */
export interface TimedCache<V> {
	present: boolean;
	value: V | undefined;
	expiresAt: number;
}

/** 新建空缓存 */
export function createTimedCache<V>(): TimedCache<V> {
	return { present: false, value: undefined, expiresAt: 0 };
}

/**
 * 读取缓存值。
 * @param cache 缓存项
 * @param now 当前时间
 * @returns 命中值；未缓存或已过期时为 undefined
 */
export function readTimedCache<V>(cache: TimedCache<V>, now = Date.now()): V | undefined {
	if (!cache.present) return undefined;
	if (now >= cache.expiresAt) {
		clearTimedCache(cache);
		return undefined;
	}
	return cache.value;
}

/**
 * 写入缓存值。
 * @param cache 缓存项
 * @param value 命中值
 * @param options 有效期（非正数表示不缓存）
 */
export function writeTimedCache<V>(
	cache: TimedCache<V>,
	value: V,
	options: { ttlMs: number; now?: number },
): void {
	if (options.ttlMs <= 0) {
		clearTimedCache(cache);
		return;
	}
	const now = options.now ?? Date.now();
	cache.present = true;
	cache.value = value;
	cache.expiresAt = now + options.ttlMs;
}

/** 清除缓存 */
export function clearTimedCache<V>(cache: TimedCache<V>): void {
	cache.present = false;
	cache.value = undefined;
	cache.expiresAt = 0;
}

/**
 * 带缓存加载：命中直接返回，未命中执行加载并在成功后写入。
 * 加载抛错时原样向上传递，不写入缓存。
 * @param options 缓存、有效期与加载函数
 * @returns 加载结果
 */
export async function loadWithTimedCache<V>(options: {
	cache: TimedCache<V>;
	ttlMs: number;
	load: () => Promise<V>;
}): Promise<V> {
	const cached = readTimedCache(options.cache);
	if (cached !== undefined) return cached;
	const value = await options.load();
	writeTimedCache(options.cache, value, { ttlMs: options.ttlMs });
	return value;
}
