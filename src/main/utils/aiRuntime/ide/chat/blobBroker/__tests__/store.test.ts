/**
 * blobBroker/store 测试 — 缓存命中、TTL、容量淘汰与磁盘持久化。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BlobBrokerStore } from '../store';
import type { BlobBrokerCacheEntry, BlobBrokerReference } from '../types';

/** 临时目录清单 */
const dirs: string[] = [];

/** 创建临时索引路径 */
function tempIndexPath(): string {
	const dir = mkdtempSync(join(tmpdir(), 'yuna-blob-broker-'));
	dirs.push(dir);
	return join(dir, 'index.json');
}

/** 构造缓存条目 */
function makeEntry(input: {
	hash: string;
	reference: BlobBrokerReference;
	inlineBytes: number;
	lastUsedAt: number;
}): BlobBrokerCacheEntry {
	return {
		hash: input.hash,
		mimeType: 'image/png',
		reference: input.reference,
		inlineBytes: input.inlineBytes,
		referenceBytes: 32,
		remoteBytes: input.inlineBytes,
		createdAt: input.lastUsedAt,
		lastUsedAt: input.lastUsedAt,
	};
}

afterEach(() => {
	for (const dir of dirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

describe('BlobBrokerStore', () => {
	it('命中缓存并累计统计', () => {
		const store = new BlobBrokerStore({
			filePath: tempIndexPath(),
			cacheCapacityBytes: 0,
			ttlMs: 0,
			now: () => 1000,
		});
		const entry = makeEntry({
			hash: 'a'.repeat(64),
			reference: { source: 'self-hosted', url: 'https://cdn.example/a.png' },
			inlineBytes: 100,
			lastUsedAt: 1000,
		});
		store.record(entry);
		const hit = store.lookup(entry.hash);
		expect(hit?.reference.url).toBe('https://cdn.example/a.png');
		const stats = store.stats();
		expect(stats.uploads).toBe(1);
		expect(stats.hits).toBe(1);
		expect(stats.savedBytes).toBe((100 - 32) * 2);
		expect(stats.bySource['self-hosted'].uploads).toBe(1);
		expect(stats.bySource['self-hosted'].hits).toBe(1);
	});

	it('TTL 到期后命中失败', () => {
		let now = 1000;
		const store = new BlobBrokerStore({
			filePath: tempIndexPath(),
			cacheCapacityBytes: 0,
			ttlMs: 500,
			now: () => now,
		});
		const entry = makeEntry({
			hash: 'b'.repeat(64),
			reference: { source: 'anonymous', url: 'https://0x0.st/b.png' },
			inlineBytes: 10,
			lastUsedAt: now,
		});
		store.record(entry);
		now += 501;
		expect(store.lookup(entry.hash)).toBeUndefined();
		expect(store.stats().entries).toBe(0);
	});

	it('容量超限淘汰最久未使用条目', () => {
		const store = new BlobBrokerStore({
			filePath: tempIndexPath(),
			cacheCapacityBytes: 10,
			ttlMs: 0,
			now: () => 10,
		});
		const older = makeEntry({
			hash: 'c'.repeat(64),
			reference: { source: 'anonymous', url: 'https://0x0.st/c.png' },
			inlineBytes: 6,
			lastUsedAt: 1,
		});
		const newer = makeEntry({
			hash: 'd'.repeat(64),
			reference: { source: 'anonymous', url: 'https://0x0.st/d.png' },
			inlineBytes: 6,
			lastUsedAt: 2,
		});
		store.record(older);
		store.record(newer);
		expect(store.lookup(older.hash)).toBeUndefined();
		expect(store.lookup(newer.hash)).toBeDefined();
		expect(store.stats().entries).toBe(1);
	});

	it('flush 后重启仍能命中', async () => {
		const filePath = tempIndexPath();
		const store = new BlobBrokerStore({
			filePath,
			cacheCapacityBytes: 0,
			ttlMs: 0,
			now: () => 1000,
			persistDebounceMs: 0,
		});
		const entry = makeEntry({
			hash: 'e'.repeat(64),
			reference: { source: 'self-hosted', url: 'https://cdn.example/e.png' },
			inlineBytes: 20,
			lastUsedAt: 1000,
		});
		store.record(entry);
		await store.flush();
		const reloaded = new BlobBrokerStore({
			filePath,
			cacheCapacityBytes: 0,
			ttlMs: 0,
			now: () => 1000,
		});
		expect(reloaded.lookup(entry.hash)?.reference.url).toBe(
			'https://cdn.example/e.png',
		);
	});

	it('provider 文件缓存按账号作用域隔离', () => {
		const store = new BlobBrokerStore({
			filePath: tempIndexPath(),
			cacheCapacityBytes: 0,
			ttlMs: 0,
			now: () => 1000,
		});
		const entry: BlobBrokerCacheEntry = {
			...makeEntry({
				hash: 'f'.repeat(64),
				reference: {
					source: 'provider-file',
					provider: 'openai',
					fileId: 'file-1',
					markerUrl: 'https://yuna-blob-file.invalid/openai/file-1',
				},
				inlineBytes: 50,
				lastUsedAt: 1000,
			}),
			providerScope: 'openai:hash:https://api.openai.com/v1',
		};
		store.record(entry);
		expect(store.lookup(entry.hash, 'openai:hash:https://api.openai.com/v1')).toBeDefined();
		expect(store.lookup(entry.hash, 'openai:other:https://api.openai.com/v1')).toBeUndefined();
	});

	it('活跃引用命中即续期，原到期后仍可命中', () => {
		let now = 1000;
		const store = new BlobBrokerStore({
			filePath: tempIndexPath(),
			cacheCapacityBytes: 0,
			ttlMs: 500,
			now: () => now,
		});
		const entry = makeEntry({
			hash: 'g'.repeat(64),
			reference: { source: 'anonymous', url: 'https://0x0.st/g.png' },
			inlineBytes: 10,
			lastUsedAt: now,
		});
		store.record(entry);
		// info 原到期时刻 1500：先在第 400ms 命中续期
		now += 400;
		expect(store.lookup(entry.hash)).toBeDefined();
		// info 已过原到期时刻，但距最近命中仅 400ms，仍在窗口内
		now += 400;
		expect(store.lookup(entry.hash)).toBeDefined();
	});

	it('provider 文件远端租约到期后命中失败并清出索引', () => {
		let now = 1000;
		const store = new BlobBrokerStore({
			filePath: tempIndexPath(),
			cacheCapacityBytes: 0,
			ttlMs: 0,
			now: () => now,
		});
		const entry: BlobBrokerCacheEntry = {
			...makeEntry({
				hash: 'h'.repeat(64),
				reference: {
					source: 'provider-file',
					provider: 'anthropic',
					fileId: 'file-expiring',
					markerUrl: 'https://yuna-blob-file.invalid/anthropic/file-expiring',
				},
				inlineBytes: 50,
				lastUsedAt: 1000,
			}),
			providerScope: 'anthropic:hash:https://api.anthropic.com',
			expiresAt: 1500,
		};
		store.record(entry);
		expect(store.lookup(entry.hash, 'anthropic:hash:https://api.anthropic.com')).toBeDefined();
		now = 1501;
		expect(store.lookup(entry.hash, 'anthropic:hash:https://api.anthropic.com')).toBeUndefined();
		expect(store.stats().entries).toBe(0);
	});

	it('sweepExpired 清理全部过期条目并更新条目数', () => {
		let now = 1000;
		const store = new BlobBrokerStore({
			filePath: tempIndexPath(),
			cacheCapacityBytes: 0,
			ttlMs: 500,
			now: () => now,
		});
		store.record(
			makeEntry({
				hash: 'i'.repeat(64),
				reference: { source: 'anonymous', url: 'https://0x0.st/i.png' },
				inlineBytes: 10,
				lastUsedAt: now,
			}),
		);
		now += 600;
		expect(store.sweepExpired()).toBe(1);
		expect(store.stats().entries).toBe(0);
	});
});
