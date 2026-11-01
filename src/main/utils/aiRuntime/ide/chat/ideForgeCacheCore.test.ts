/**
 * ideForgeCacheCore 测试：better-sqlite3 走内存替身（Electron ABI 原生模块在系统 Node 下不可加载）。
 */
jest.mock('better-sqlite3', () => {
	// eslint-disable-next-line @typescript-eslint/no-require-imports
	const helper = require('./__tests__/helpers/forgeSqliteFake') as typeof import('./__tests__/helpers/forgeSqliteFake');
	return helper.createFakeBetterSqlite3();
});

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { FakeDatabase } from './__tests__/helpers/forgeSqliteFake';
import {
	FORGE_CACHE_SCHEMA_VERSION,
	formatFreshnessNote,
	getOrFetchView,
	getRetainedGeneration,
	invalidateForgeCacheForNumber,
	invalidateForgeCacheForRepo,
	invalidateForgePullRequestsForRepo,
	normalizeForgeRepoKey,
	resolveForgeCacheAuthKey,
	resolveForgeCacheTtl,
	retainCachedGeneration,
	resetForgeCacheAuthKeyForTests,
	resetForgeCacheForTests,
	type ForgeCacheSettings,
} from './ideForgeCacheCore';

/** 实时抓取器工厂（计数调用次数） */
function makeFetch(rendered: string, counter: { calls: number }): () => Promise<{ rendered: string; payload: { files: number } }> {
	return async () => {
		counter.calls += 1;
		return { rendered, payload: { files: 1 } };
	};
}

/** 判断内存行表中是否存在以给定后缀结尾的主键（auth_key 维度对断言透明） */
function hasRowKey(suffix: string): boolean {
	return [...FakeDatabase.sharedState.live.keys()].some((key) => key.endsWith(suffix));
}

describe('ideForgeCacheCore', () => {
	/** 原始令牌环境（用例结束恢复） */
	const originalGhToken = process.env.GH_TOKEN;

	beforeEach(() => {
		// info 固定凭据环境：派生指纹在任意机器上都稳定且不为 null
		process.env.GH_TOKEN = 'forge-cache-test-token';
		FakeDatabase.resetSharedState();
		resetForgeCacheAuthKeyForTests();
		resetForgeCacheForTests(path.join(os.tmpdir(), 'forge-cache-test.sqlite'));
	});

	afterAll(() => {
		if (originalGhToken === undefined) delete process.env.GH_TOKEN;
		else process.env.GH_TOKEN = originalGhToken;
	});

	it('normalizeForgeRepoKey：默认实例前缀剥离 + 非默认 host 保留', () => {
		const originalGhHost = process.env.GH_HOST;
		const originalGitlabHost = process.env.GITLAB_HOST;
		try {
			delete process.env.GH_HOST;
			delete process.env.GITLAB_HOST;
			expect(normalizeForgeRepoKey('GitHub.com/Acme/App')).toBe('acme/app');
			expect(normalizeForgeRepoKey('GitLab.com/G/Proj')).toBe('g/proj');
			expect(normalizeForgeRepoKey('gitlab.example.com/g/p')).toBe('gitlab.example.com/g/p');
			// info 配置了默认实例后，该实例前缀同样剥离、其余 host 保留
			process.env.GH_HOST = 'ghe.example.com';
			expect(normalizeForgeRepoKey('ghe.example.com/o/r')).toBe('o/r');
			expect(normalizeForgeRepoKey('github.com/o/r')).toBe('github.com/o/r');
		} finally {
			if (originalGhHost === undefined) delete process.env.GH_HOST;
			else process.env.GH_HOST = originalGhHost;
			if (originalGitlabHost === undefined) delete process.env.GITLAB_HOST;
			else process.env.GITLAB_HOST = originalGitlabHost;
		}
	});

	it('resolveForgeCacheAuthKey：无凭据材料为 null；令牌参与指纹且不落原文', () => {
		const missing = path.join(os.tmpdir(), `no-forge-hosts-${Date.now()}.yml`);
		expect(resolveForgeCacheAuthKey('github', 'github.com', { env: {}, configPath: missing })).toBeNull();
		const keyA = resolveForgeCacheAuthKey('github', 'github.com', { env: { GH_TOKEN: 'token-alpha' }, configPath: missing });
		const keyB = resolveForgeCacheAuthKey('github', 'github.com', { env: { GH_TOKEN: 'token-beta' }, configPath: missing });
		expect(keyA).not.toBeNull();
		expect(keyA).not.toBe(keyB);
		expect(keyA).not.toContain('token-alpha');
		expect(keyA?.startsWith('github.com:')).toBe(true);
	});

	it('resolveForgeCacheAuthKey：配置文件内容参与指纹（无环境令牌也能派生）', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-auth-'));
		const configPath = path.join(dir, 'hosts.yml');
		try {
			fs.writeFileSync(configPath, 'github.com:\n  oauth_token: SECRET-VALUE\n', 'utf8');
			const key = resolveForgeCacheAuthKey('github', 'github.com', { env: {}, configPath });
			expect(key).not.toBeNull();
			expect(key).not.toContain('SECRET-VALUE');
			expect(resolveForgeCacheAuthKey('gitlab', 'gitlab.com', { env: {}, configPath })).not.toBe(key);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it('resolveForgeCacheTtl：默认常量与 settings 覆盖', () => {
		expect(resolveForgeCacheTtl()).toEqual({ softMs: 300 * 1000, hardMs: 7 * 24 * 60 * 60 * 1000, enabled: true });
		expect(resolveForgeCacheTtl({ forgeCache: { softTtlSec: 10, hardTtlSec: 60, enabled: false } })).toEqual({
			softMs: 10 * 1000,
			hardMs: 60 * 1000,
			enabled: false,
		});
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

	it('auth_key 隔离：不同凭据指纹各自成行，互不命中', async () => {
		const counter = { calls: 0 };
		const now = 1_000_000;
		const lookup = (authKey: string, at: number) =>
			getOrFetchView({
				repo: 'acme/app',
				kind: 'issue',
				number: 5,
				includeComments: true,
				authKey,
				fetchFresh: async () => {
					counter.calls += 1;
					return { rendered: authKey === 'account-a' ? 'body-a' : 'body-b', payload: { files: 1 } };
				},
				now: at,
			});
		const first = await lookup('account-a', now);
		expect(first.status).toBe('miss');
		const other = await lookup('account-b', now + 1);
		expect(other.status).toBe('miss');
		expect(other.rendered).toBe('body-b');
		const again = await lookup('account-a', now + 2);
		expect(again.status).toBe('fresh');
		expect(again.rendered).toBe('body-a');
		expect(FakeDatabase.sharedState.live.size).toBe(2);
	});

	it('authKey=null：绕过持久缓存恒实时抓取（disabled）', async () => {
		const counter = { calls: 0 };
		const now = 1_000_000;
		const lookup = (at: number) =>
			getOrFetchView({
				repo: 'acme/app',
				kind: 'issue',
				number: 6,
				includeComments: false,
				authKey: null,
				fetchFresh: makeFetch('live', counter),
				now: at,
			});
		const first = await lookup(now);
		expect(first.status).toBe('disabled');
		await lookup(now + 1);
		expect(counter.calls).toBe(2);
		expect(FakeDatabase.sharedState.live.size).toBe(0);
	});

	it('source_url：抓取结果写入行并在后续命中读回', async () => {
		const now = 1_000_000;
		const options = {
			repo: 'acme/app',
			kind: 'issue' as const,
			number: 7,
			includeComments: false,
			authKey: 'account-a',
		};
		const first = await getOrFetchView({
			...options,
			fetchFresh: async () => ({
				rendered: 'view',
				payload: { files: 1 },
				sourceUrl: 'https://github.com/acme/app/issues/7',
			}),
			now,
		});
		expect(first.sourceUrl).toBe('https://github.com/acme/app/issues/7');
		const second = await getOrFetchView({
			...options,
			fetchFresh: async () => {
				throw new Error('应当命中缓存');
			},
			now: now + 1000,
		});
		expect(second.status).toBe('fresh');
		expect(second.sourceUrl).toBe('https://github.com/acme/app/issues/7');
	});

	it('settings 注入：软 TTL 缩短即同步刷新；enabled=false 恒 disabled', async () => {
		const counter = { calls: 0 };
		const now = 1_000_000;
		const lookup = (settings?: ForgeCacheSettings, at: number = now) =>
			getOrFetchView({
				repo: 'acme/app',
				kind: 'issue',
				number: 12,
				includeComments: false,
				authKey: 'account-a',
				fetchFresh: makeFetch(`v${counter.calls}`, counter),
				now: at,
				...(settings ? { settings } : {}),
			});
		await lookup(undefined, now);
		const refreshed = await lookup({ forgeCache: { softTtlSec: 5 } }, now + 10_000);
		expect(refreshed.status).toBe('refreshed');
		const disabled = await lookup({ forgeCache: { enabled: false } }, now + 10_001);
		expect(disabled.status).toBe('disabled');
		const fresh = await lookup(undefined, now + 60_000);
		expect(fresh.status).toBe('fresh');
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

	it('代次按 auth_key 隔离：他账号读不到钉住快照；enabled=false 拒绝读取', () => {
		retainCachedGeneration({
			repo: 'acme/app',
			kind: 'pr-diff',
			number: 8,
			rendered: 'unified',
			payload: { files: 1 },
			fetchedAt: 777,
			authKey: 'account-a',
		});
		expect(getRetainedGeneration('acme/app', 'pr-diff', 8, 777, 'account-a')).not.toBeNull();
		expect(getRetainedGeneration('acme/app', 'pr-diff', 8, 777, 'account-b')).toBeNull();
		expect(getRetainedGeneration('acme/app', 'pr-diff', 8, 777, 'account-a', { forgeCache: { enabled: false } })).toBeNull();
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
		expect(hasRowKey('|acme/app|issue|4|0')).toBe(true);
		expect(hasRowKey('|acme/app|pr-diff|3|0')).toBe(false);
		invalidateForgeCacheForRepo('acme/app');
		expect(FakeDatabase.sharedState.live.size).toBe(0);
	});

	it('schema 版本不符：旧库整表重建；版本相符再次打开不重建', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-schema-'));
		const dbPath = path.join(dir, 'forge-cache.sqlite');
		const indexFile = `${dbPath}.index.json`;
		const counter = { calls: 0 };
		// info 用真实时刻：重开触发的清扫按落盘时刻计硬 TTL
		const now = Date.now();
		const options = {
			repo: 'acme/app',
			kind: 'issue' as const,
			number: 21,
			includeComments: false,
			authKey: 'account-a',
		};
		try {
			// info 模拟旧库：文件已存在且版本标记落后
			fs.writeFileSync(dbPath, '');
			fs.writeFileSync(indexFile, JSON.stringify({ version: 1 }), 'utf8');
			FakeDatabase.resetSharedState();
			FakeDatabase.sharedState.live.set('legacy|issue|1|0', {
				auth_key: 'legacy',
				repo: 'acme/old',
				kind: 'issue',
				number: 1,
				include_comments: 0,
				fetched_at: 1,
				payload: '{}',
				rendered: 'legacy',
				source_url: '',
			});
			resetForgeCacheForTests(dbPath);
			const first = await getOrFetchView({ ...options, fetchFresh: makeFetch('v1', counter), now });
			expect(first.status).toBe('miss');
			expect(FakeDatabase.sharedState.live.has('legacy|issue|1|0')).toBe(false);
			expect(JSON.parse(fs.readFileSync(indexFile, 'utf8')) as { version?: number }).toMatchObject({
				version: FORGE_CACHE_SCHEMA_VERSION,
			});
			// info 版本相符的再次打开不重建：既有行继续命中
			const retainedKeys = [...FakeDatabase.sharedState.live.keys()];
			resetForgeCacheForTests(dbPath);
			const second = await getOrFetchView({ ...options, fetchFresh: makeFetch('v2', counter), now: now + 1000 });
			expect(second.status).toBe('fresh');
			expect(second.rendered).toBe('v1');
			expect([...FakeDatabase.sharedState.live.keys()]).toEqual(retainedKeys);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
			resetForgeCacheForTests(path.join(os.tmpdir(), 'forge-cache-test.sqlite'));
		}
	});

	it('formatFreshnessNote：五态文案', () => {
		expect(formatFreshnessNote('miss', 0)).toBe('Fetched live');
		expect(formatFreshnessNote('refreshed', 0)).toBe('Fetched live');
		expect(formatFreshnessNote('disabled', 0)).toBe('Cache disabled; fetched live');
		expect(formatFreshnessNote('fresh', 1_000_000, 1_000_000 + 30_000)).toBe('Cached: 30s ago');
		expect(formatFreshnessNote('stale', 1_000_000, 1_000_000 + 7_200_000)).toContain('WARNING');
	});
});
