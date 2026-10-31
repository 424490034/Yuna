/**
 * ideForgeCacheCore 测试：better-sqlite3 走内存替身（Electron ABI 原生模块在系统 Node 下不可加载）。
 */
jest.mock('better-sqlite3', () => {
	// eslint-disable-next-line @typescript-eslint/no-require-imports
	const helper = require('./__tests__/helpers/forgeSqliteFake') as typeof import('./__tests__/helpers/forgeSqliteFake');
	return helper.createFakeBetterSqlite3();
});

import { FakeDatabase } from './__tests__/helpers/forgeSqliteFake';
import {
	formatFreshnessNote,
	getOrFetchView,
	getRetainedGeneration,
	invalidateForgeCacheForNumber,
	invalidateForgeCacheForRepo,
	invalidateForgePullRequestsForRepo,
	normalizeForgeRepoKey,
	retainCachedGeneration,
	resetForgeCacheForTests,
} from './ideForgeCacheCore';

/** 实时抓取器工厂（计数调用次数） */
function makeFetch(rendered: string, counter: { calls: number }): () => Promise<{ rendered: string; payload: { files: number } }> {
	return async () => {
		counter.calls += 1;
		return { rendered, payload: { files: 1 } };
	};
}

describe('ideForgeCacheCore', () => {
	beforeEach(() => {
		FakeDatabase.resetSharedState();
		resetForgeCacheForTests('/tmp/forge-cache-test.sqlite');
	});

	it('normalizeForgeRepoKey：github.com 前缀剥离 + 小写', () => {
		expect(normalizeForgeRepoKey('GitHub.com/Acme/App')).toBe('acme/app');
		expect(normalizeForgeRepoKey('gitlab.example.com/g/p')).toBe('gitlab.example.com/g/p');
	});

	it('miss → 写回 → fresh 直读', async () => {
		const counter = { calls: 0 };
		const now = 1_000_000;
		const first = await getOrFetchView({
			repo: 'acme/app',
			kind: 'issue',
			number: 7,
			includeComments: true,
			fetchFresh: makeFetch('issue body', counter),
			now,
		});
		expect(first.status).toBe('miss');
		expect(counter.calls).toBe(1);
		const second = await getOrFetchView({
			repo: 'acme/app',
			kind: 'issue',
			number: 7,
			includeComments: true,
			fetchFresh: makeFetch('issue body v2', counter),
			now: now + 60_000,
		});
		expect(second.status).toBe('fresh');
		expect(second.rendered).toBe('issue body');
		expect(counter.calls).toBe(1);
	});

	it('includeComments 分行：comments=0 命中独立行', async () => {
		const counter = { calls: 0 };
		const now = 1_000_000;
		await getOrFetchView({
			repo: 'acme/app',
			kind: 'issue',
			number: 3,
			includeComments: true,
			fetchFresh: makeFetch('with', counter),
			now,
		});
		const without = await getOrFetchView({
			repo: 'acme/app',
			kind: 'issue',
			number: 3,
			includeComments: false,
			fetchFresh: makeFetch('without', counter),
			now: now + 1,
		});
		expect(without.status).toBe('miss');
		expect(without.rendered).toBe('without');
		expect(counter.calls).toBe(2);
	});

	it('issue 超软 TTL：同步刷新（refreshed）', async () => {
		const counter = { calls: 0 };
		const now = 1_000_000;
		await getOrFetchView({
			repo: 'acme/app',
			kind: 'issue',
			number: 7,
			includeComments: true,
			fetchFresh: makeFetch('v1', counter),
			now,
		});
		const refreshed = await getOrFetchView({
			repo: 'acme/app',
			kind: 'issue',
			number: 7,
			includeComments: true,
			fetchFresh: makeFetch('v2', counter),
			now: now + 400_000,
		});
		expect(refreshed.status).toBe('refreshed');
		expect(refreshed.rendered).toBe('v2');
	});

	it('issue 超软 TTL 刷新失败：降级 stale 缓存行', async () => {
		const counter = { calls: 0 };
		const now = 1_000_000;
		await getOrFetchView({
			repo: 'acme/app',
			kind: 'issue',
			number: 8,
			includeComments: true,
			fetchFresh: makeFetch('cached', counter),
			now,
		});
		const stale = await getOrFetchView({
			repo: 'acme/app',
			kind: 'issue',
			number: 8,
			includeComments: true,
			fetchFresh: async () => {
				throw new Error('gh down');
			},
			now: now + 400_000,
		});
		expect(stale.status).toBe('stale');
		expect(stale.rendered).toBe('cached');
	});

	it('pr-diff 超软 TTL：返回 stale 且不阻塞（后台刷新）', async () => {
		const counter = { calls: 0 };
		const now = 1_000_000;
		await getOrFetchView({
			repo: 'acme/app',
			kind: 'pr-diff',
			number: 9,
			includeComments: false,
			fetchFresh: makeFetch('diff v1', counter),
			now,
		});
		const stale = await getOrFetchView({
			repo: 'acme/app',
			kind: 'pr-diff',
			number: 9,
			includeComments: false,
			fetchFresh: makeFetch('diff v2', counter),
			now: now + 400_000,
		});
		expect(stale.status).toBe('stale');
		expect(stale.rendered).toBe('diff v1');
		await new Promise((resolve) => setImmediate(resolve));
		expect(counter.calls).toBe(2);
	});

	it('超硬 TTL：丢弃行按 miss 处理', async () => {
		const counter = { calls: 0 };
		const now = 1_000_000;
		await getOrFetchView({
			repo: 'acme/app',
			kind: 'pr-diff',
			number: 11,
			includeComments: false,
			fetchFresh: makeFetch('old', counter),
			now,
		});
		const afterHard = await getOrFetchView({
			repo: 'acme/app',
			kind: 'pr-diff',
			number: 11,
			includeComments: false,
			fetchFresh: makeFetch('new', counter),
			now: now + 8 * 24 * 60 * 60 * 1000,
		});
		expect(afterHard.status).toBe('miss');
		expect(afterHard.rendered).toBe('new');
	});

	it('代次：retain → getRetainedGeneration 读回；同内容幂等同 id', async () => {
		const id = retainCachedGeneration({
			repo: 'acme/app',
			kind: 'pr-diff',
			number: 7,
			rendered: 'unified',
			payload: { files: 2 },
			fetchedAt: 555,
		});
		expect(id).toBe(555);
		const again = retainCachedGeneration({
			repo: 'acme/app',
			kind: 'pr-diff',
			number: 7,
			rendered: 'unified',
			payload: { files: 2 },
			fetchedAt: 555,
		});
		expect(again).toBe(555);
		const row = getRetainedGeneration<{ files: number }>('acme/app', 'pr-diff', 7, 555);
		expect(row?.rendered).toBe('unified');
		expect(row?.payload.files).toBe(2);
		const missing = getRetainedGeneration('acme/app', 'pr-diff', 7, 999);
		expect(missing).toBeNull();
	});

	it('失效：按编号 / 按仓库 / 仅 PR 行', async () => {
		const counter = { calls: 0 };
		const now = 1_000_000;
		const lookup = (repo: string, kind: 'issue' | 'pr-diff', number: number) =>
			getOrFetchView({ repo, kind, number, includeComments: false, fetchFresh: makeFetch('x', counter), now });
		await lookup('acme/app', 'issue', 1);
		await lookup('acme/app', 'pr-diff', 2);
		await lookup('acme/other', 'issue', 2);
		invalidateForgeCacheForNumber(2);
		expect(FakeDatabase.sharedState.live.size).toBe(1);
		await lookup('acme/app', 'pr-diff', 3);
		await lookup('acme/app', 'issue', 4);
		invalidateForgePullRequestsForRepo('acme/app');
		expect(FakeDatabase.sharedState.live.has('acme/app|issue|4|0')).toBe(true);
		expect(FakeDatabase.sharedState.live.has('acme/app|pr-diff|3|0')).toBe(false);
		invalidateForgeCacheForRepo('acme/app');
		expect(FakeDatabase.sharedState.live.size).toBe(0);
	});

	it('formatFreshnessNote：五态文案', () => {
		expect(formatFreshnessNote('miss', 0)).toBe('Fetched live');
		expect(formatFreshnessNote('refreshed', 0)).toBe('Fetched live');
		expect(formatFreshnessNote('disabled', 0)).toBe('Cache disabled; fetched live');
		expect(formatFreshnessNote('fresh', 1_000_000, 1_000_000 + 30_000)).toBe('Cached: 30s ago');
		expect(formatFreshnessNote('stale', 1_000_000, 1_000_000 + 7_200_000)).toContain('WARNING');
	});
});
