/**
 * blobBroker/concurrency — 轻量并发映射（按上限并发、保持结果顺序）。
 */

/**
 * 并发映射：最多 limit 个任务同时执行，结果顺序与输入一致。
 * @param items 输入项
 * @param limit 并发上限
 * @param mapper 单项执行体
 * @returns 与输入同序的结果数组
 */
export async function mapLimit<T, R>(
	items: readonly T[],
	limit: number,
	mapper: (item: T) => Promise<R>,
): Promise<R[]> {
	const results = new Array<R>(items.length);
	let cursor = 0;
	const worker = async (): Promise<void> => {
		for (;;) {
			const index = cursor;
			cursor += 1;
			if (index >= items.length) {
				return;
			}
			results[index] = await mapper(items[index]);
		}
	};
	const workers = Array.from(
		{ length: Math.min(Math.max(1, limit), items.length) },
		() => worker(),
	);
	await Promise.all(workers);
	return results;
}
