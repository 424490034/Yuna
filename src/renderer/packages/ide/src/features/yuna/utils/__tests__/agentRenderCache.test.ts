/**
 * 渲染缓存与并发队列测试：LRU 淘汰、稳定哈希与串行并发上限。
 */
import { BoundedLruCache, createSerialQueue, hashRenderKey } from '../../../../../../agent-chat/src/utils/agentRenderCache';

describe('BoundedLruCache', () => {
	it('命中刷新最近使用顺序，超容量淘汰最旧条目', () => {
		const cache = new BoundedLruCache<number>(2);
		cache.set('a', 1);
		cache.set('b', 2);
		// 访问 a 后，a 变为最近使用，再写入 c 应淘汰 b
		expect(cache.get('a')).toBe(1);
		cache.set('c', 3);
		expect(cache.size).toBe(2);
		expect(cache.get('b')).toBeUndefined();
		expect(cache.get('a')).toBe(1);
		expect(cache.get('c')).toBe(3);
	});

	it('拒绝非法容量', () => {
		expect(() => new BoundedLruCache<number>(0)).toThrow();
		expect(() => new BoundedLruCache<number>(1.5)).toThrow();
	});
});

describe('hashRenderKey', () => {
	it('相同分段输入得到相同摘要', () => {
		expect(hashRenderKey(['diff', 'a\nb'])).toBe(hashRenderKey(['diff', 'a\nb']));
	});

	it('分段边界不同得到不同摘要', () => {
		expect(hashRenderKey(['ab', 'c'])).not.toBe(hashRenderKey(['a', 'bc']));
	});
});

describe('createSerialQueue', () => {
	it('并发上限为 1，任务逐个执行', async () => {
		const queue = createSerialQueue(4);
		let active = 0;
		let peak = 0;
		const runOne = (delay: number) =>
			queue.run(
				() =>
					new Promise<number>((resolve) => {
						active += 1;
						peak = Math.max(peak, active);
						setTimeout(() => {
							active -= 1;
							resolve(delay);
						}, delay);
					})
			);
		const results = await Promise.all([runOne(5), runOne(1), runOne(1)]);
		expect(results).toEqual([5, 1, 1]);
		expect(peak).toBe(1);
	});

	it('排队超过上限时立即拒绝', async () => {
		const queue = createSerialQueue(1);
		let release: () => void = () => {};
		const blocking = queue.run(
			() =>
				new Promise<void>((resolve) => {
					release = resolve;
				})
		);
		const queued = queue.run(() => Promise.resolve('queued'));
		const rejected = queue.run(() => Promise.resolve('rejected'));
		await expect(rejected).rejects.toThrow('排队已满');
		release();
		await expect(blocking).resolves.toBeUndefined();
		await expect(queued).resolves.toBe('queued');
	});
});
