/**
 * daemonCacheCore 单测 — 命中、过期、显式失效与错误不缓存。
 */

import {
	clearTimedCache,
	createTimedCache,
	loadWithTimedCache,
	readTimedCache,
	writeTimedCache,
} from '../daemonCacheCore';

describe('daemonCacheCore', () => {
	it('有效期内命中缓存且不重复加载', async () => {
		const cache = createTimedCache<string>();
		let loads = 0;
		const load = async (): Promise<string> => {
			loads += 1;
			return `token-${loads}`;
		};

		const first = await loadWithTimedCache({ cache, ttlMs: 60_000, load });
		const second = await loadWithTimedCache({ cache, ttlMs: 60_000, load });

		expect(first).toBe('token-1');
		expect(second).toBe('token-1');
		expect(loads).toBe(1);
	});

	it('缓存过期后重新加载', async () => {
		const cache = createTimedCache<string>();
		let loads = 0;
		const load = async (): Promise<string> => {
			loads += 1;
			return `token-${loads}`;
		};

		writeTimedCache(cache, 'stale', { ttlMs: 1, now: 1_000 });
		expect(readTimedCache(cache, 1_000)).toBe('stale');
		expect(readTimedCache(cache, 1_001)).toBeUndefined();

		const value = await loadWithTimedCache({ cache, ttlMs: 60_000, load });
		expect(value).toBe('token-1');
		expect(loads).toBe(1);
	});

	it('显式失效后重新加载', async () => {
		const cache = createTimedCache<string>();
		let loads = 0;
		const load = async (): Promise<string> => {
			loads += 1;
			return `token-${loads}`;
		};

		await loadWithTimedCache({ cache, ttlMs: 60_000, load });
		clearTimedCache(cache);
		const value = await loadWithTimedCache({ cache, ttlMs: 60_000, load });

		expect(value).toBe('token-2');
		expect(loads).toBe(2);
	});

	it('加载失败不写入缓存，下次仍重新加载', async () => {
		const cache = createTimedCache<string>();
		let loads = 0;
		const load = async (): Promise<string> => {
			loads += 1;
			if (loads === 1) throw new Error('read failed');
			return 'token-ok';
		};

		await expect(loadWithTimedCache({ cache, ttlMs: 60_000, load })).rejects.toThrow('read failed');
		expect(cache.present).toBe(false);
		await expect(loadWithTimedCache({ cache, ttlMs: 60_000, load })).resolves.toBe('token-ok');
		expect(loads).toBe(2);
	});
});
