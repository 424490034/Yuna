import { parseInternalUrl } from './ideUrlParseCore';
import {
	IdeIssueUrlHandler,
	IdePrUrlHandler,
	parseForgeItemUrl,
	parseGitRemoteRepoRef,
	parseUnifiedDiff,
	renderDiffFamilyResource,
	type ForgeCli,
} from './ideIssuePrUrlCore';
import type { ForgeCacheApi, ForgeCacheLookupOptions } from './ideForgeCacheCore';

/** 测试缓存门面：内存行 + 可注入状态（不触 SQLite） */
function makeMemoryCache(options?: { status?: 'miss' | 'fresh' | 'refreshed' | 'stale' | 'disabled'; fetchedAt?: number }): ForgeCacheApi & {
	rows: Map<string, { rendered: string; payload: unknown; fetchedAt: number }>;
	generations: Map<string, { rendered: string; payload: unknown; fetchedAt: number }>;
} {
	const rows = new Map<string, { rendered: string; payload: unknown; fetchedAt: number }>();
	const generations = new Map<string, { rendered: string; payload: unknown; fetchedAt: number }>();
	let seq = 1_000;
	const keyOf = <T>(opts: ForgeCacheLookupOptions<T>): string => `${opts.repo}|${opts.kind}|${opts.number}|${opts.includeComments ? 1 : 0}`;
	return {
		rows,
		generations,
		async getOrFetchView<T>(opts: ForgeCacheLookupOptions<T>) {
			const key = keyOf(opts);
			const cached = rows.get(key);
			const status = options?.status ?? (cached ? 'fresh' : 'miss');
			if (cached && status === 'fresh') {
				return { rendered: cached.rendered, payload: cached.payload as T, status, fetchedAt: cached.fetchedAt };
			}
			if (cached && status === 'stale') {
				return { rendered: cached.rendered, payload: cached.payload as T, status, fetchedAt: cached.fetchedAt };
			}
			const fresh = await opts.fetchFresh();
			const fetchedAt = options?.fetchedAt ?? (seq += 1);
			rows.set(key, { rendered: fresh.rendered, payload: fresh.payload, fetchedAt });
			return { ...fresh, status: status === 'stale' ? 'stale' : status, fetchedAt };
		},
		retainGeneration(input) {
			generations.set(`${input.repo}|${input.number}|${input.fetchedAt ?? 0}`, {
				rendered: input.rendered,
				payload: input.payload,
				fetchedAt: input.fetchedAt ?? 0,
			});
			return input.fetchedAt ?? 0;
		},
		getRetainedGeneration<T>(repo: string, _kind: string, number: number, fetchedAt: number) {
			const row = generations.get(`${repo}|${number}|${fetchedAt}`);
			if (!row) return null;
			return { rendered: row.rendered, payload: row.payload as T, status: 'fresh', fetchedAt: row.fetchedAt, retainedAt: row.fetchedAt };
		},
	};
}

/** 测试 CLI（记录调用参数；按前缀返回预设输出） */
function makeCli(options?: { available?: boolean; respond?: (args: readonly string[]) => string | undefined }): ForgeCli {
	return {
		available: () => options?.available ?? true,
		run: async (args) => {
			const output = options?.respond?.(args);
			if (output === undefined) throw new Error(`gh failed: no response for ${args.join(' ')}`);
			return output;
		},
	};
}

/** 最小 issue 列表 JSON */
const ISSUE_LIST_JSON = JSON.stringify([
	{ number: 7, title: 'Bug title', state: 'OPEN', author: { login: 'alice' }, labels: [{ name: 'bug' }], createdAt: '2026-01-01', updatedAt: '2026-01-02' },
]);

/** 最小 issue 详情 JSON */
const ISSUE_VIEW_JSON = JSON.stringify({
	number: 7,
	title: 'Bug title',
	state: 'OPEN',
	author: { login: 'alice' },
	labels: [{ name: 'bug' }],
	createdAt: '2026-01-01',
	updatedAt: '2026-01-02',
	body: 'Steps to reproduce',
	comments: [{ author: { login: 'bob' }, body: 'reproduced', createdAt: '2026-01-03' }],
});

/** 双文件 unified diff 样本 */
const DIFF_SAMPLE = [
	'diff --git a/src/a.ts b/src/a.ts',
	'index 111..222 100644',
	'--- a/src/a.ts',
	'+++ b/src/a.ts',
	'@@ -1,2 +1,2 @@',
	'-old',
	'+new',
	' same',
	'diff --git a/src/b.ts b/src/b.ts',
	'new file mode 100644',
	'--- /dev/null',
	'+++ b/src/b.ts',
	'@@ -0,0 +1 @@',
	'+created',
	'',
].join('\n');

describe('forge 解析助手', () => {
	it('parseGitRemoteRepoRef：https/ssh shorthand/enterprise', () => {
		expect(parseGitRemoteRepoRef('https://github.com/acme/app.git')).toBe('acme/app');
		expect(parseGitRemoteRepoRef('git@github.com:acme/app.git')).toBe('acme/app');
		expect(parseGitRemoteRepoRef('https://gitlab.example.com/group/app.git')).toBe('gitlab.example.com/group/app');
		expect(parseGitRemoteRepoRef('not-a-url')).toBeUndefined();
	});

	it('parseUnifiedDiff：文件切片 + 行计数 + 变更类型', () => {
		const payload = parseUnifiedDiff(DIFF_SAMPLE);
		expect(payload.files).toHaveLength(2);
		expect(payload.files[0]?.path).toBe('src/a.ts');
		expect(payload.files[0]?.additions).toBe(1);
		expect(payload.files[0]?.deletions).toBe(1);
		expect(payload.files[1]?.changeType).toBe('new');
		expect(payload.files[1]?.additions).toBe(1);
	});

	it('renderDiffFamilyResource：list/all/slice 三态与越界错误', () => {
		const url = parseInternalUrl('pr://acme/app/7/diff');
		const payload = parseUnifiedDiff(DIFF_SAMPLE);
		const list = renderDiffFamilyResource(url, 'list', undefined, payload, {
			baseUrl: 'pr://acme/app/7',
			heading: 'Pull Request Diff: acme/app#7',
			noun: 'PR',
		});
		expect(list.content).toContain('pr://acme/app/7/diff/1');
		const all = renderDiffFamilyResource(parseInternalUrl('pr://acme/app/7/diff/all'), 'all', undefined, payload, {
			baseUrl: 'pr://acme/app/7',
			heading: 'x',
			noun: 'PR',
		});
		expect(all.content).toContain('+++ b/src/a.ts');
		const slice = renderDiffFamilyResource(parseInternalUrl('pr://acme/app/7/diff/1'), 'slice', 1, payload, {
			baseUrl: 'pr://acme/app/7',
			heading: 'x',
			noun: 'PR',
		});
		expect(slice.content).toContain('src/a.ts');
		expect(slice.content).not.toContain('src/b.ts');
		expect(() =>
			renderDiffFamilyResource(parseInternalUrl('pr://acme/app/7/diff/9'), 'slice', 9, payload, {
				baseUrl: 'pr://acme/app/7',
				heading: 'x',
				noun: 'PR',
			}),
		).toThrow(/out of range/);
	});

	it('parseForgeItemUrl：四形态 + enterprise 前缀 + issue 无 diff 拒绝', () => {
		expect(parseForgeItemUrl(parseInternalUrl('issue://'), 'issue')).toMatchObject({ kind: 'list', state: 'open' });
		expect(parseForgeItemUrl(parseInternalUrl('issue://7'), 'issue')).toMatchObject({ kind: 'single', number: 7, comments: true });
		expect(parseForgeItemUrl(parseInternalUrl('issue://acme/app'), 'issue')).toMatchObject({ kind: 'list', repo: 'acme/app' });
		expect(parseForgeItemUrl(parseInternalUrl('issue://acme/app/7?comments=0'), 'issue')).toMatchObject({
			kind: 'single',
			repo: 'acme/app',
			comments: false,
		});
		expect(parseForgeItemUrl(parseInternalUrl('pr://ghe.example.com/acme/app/7'), 'pr')).toMatchObject({
			kind: 'single',
			repo: 'ghe.example.com/acme/app',
			number: 7,
		});
		expect(parseForgeItemUrl(parseInternalUrl('pr://7/diff'), 'pr')).toMatchObject({ kind: 'pr-diff', mode: 'list' });
		expect(parseForgeItemUrl(parseInternalUrl('pr://7/diff/all'), 'pr')).toMatchObject({ kind: 'pr-diff', mode: 'all' });
		expect(parseForgeItemUrl(parseInternalUrl('pr://7/diff/2'), 'pr')).toMatchObject({ kind: 'pr-diff', mode: 'slice', index: 2 });
		expect(() => parseForgeItemUrl(parseInternalUrl('issue://7/diff'), 'issue')).toThrow(/do not have a diff/);
		expect(() => parseForgeItemUrl(parseInternalUrl('issue://acme/app/not-a-number'), 'issue')).toThrow(/Invalid issue:\/\/ number/);
		// info ?at= 钉住代次：解析为 fetchedAt（无效值显式报错）
		expect(parseForgeItemUrl(parseInternalUrl('pr://7/diff?at=3'), 'pr')).toMatchObject({ kind: 'pr-diff', mode: 'list', fetchedAt: 3 });
		expect(() => parseForgeItemUrl(parseInternalUrl('pr://7/diff?at=abc'), 'pr')).toThrow(/positive integer cache generation/);
	});
});

describe('issue:// handler', () => {
	it('spec：remote backing + lines 选择器 + 不可变', () => {
		const handler = new IdeIssueUrlHandler(makeCli());
		expect(handler.spec.backing).toBe('remote');
		expect(handler.spec.selectors).toBe('lines');
		expect(handler.spec.immutable).toBe(true);
		expect(handler.spec.write).toBeUndefined();
	});

	it('列表渲染（--repo 显式 + author/label 透传）', async () => {
		const seen: string[][] = [];
		const handler = new IdeIssueUrlHandler(
			makeCli({
				respond: (args) => {
					seen.push([...args]);
					return ISSUE_LIST_JSON;
				},
			}),
		);
		const resource = await handler.resolve(parseInternalUrl('issue://acme/app?state=closed&limit=5&author=alice&label=bug'), {
			cwd: '/tmp',
		});
		expect(resource.content).toContain('# Issues in acme/app (closed, up to 5)');
		expect(resource.content).toContain('#7');
		expect(resource.content).toContain('issue://acme/app/7');
		expect(seen[0]).toEqual(
			expect.arrayContaining(['issue', 'list', '--repo', 'acme/app', '--state', 'closed', '--limit', '5', '--author', 'alice', '--label', 'bug']),
		);
	});

	it('单条渲染含评论；comments=0 抑制并注记', async () => {
		const handler = new IdeIssueUrlHandler(makeCli({ respond: () => ISSUE_VIEW_JSON }));
		const withComments = await handler.resolve(parseInternalUrl('issue://acme/app/7'), { cwd: '/tmp' });
		expect(withComments.content).toContain('## Comments');
		expect(withComments.content).toContain('reproduced');
		const without = await handler.resolve(parseInternalUrl('issue://acme/app/7?comments=0'), { cwd: '/tmp' });
		expect(without.content).not.toContain('## Comments');
		expect(without.notes).toContain('Comments disabled');
	});

	it('gh 不在 PATH：resolve 报可用性错误、promptDoc 不广告、complete 空', async () => {
		const handler = new IdeIssueUrlHandler(makeCli({ available: false }));
		await expect(handler.resolve(parseInternalUrl('issue://'), { cwd: '/tmp' })).rejects.toThrow(/gh CLI not found on PATH/);
		expect(handler.promptDoc()).toBeUndefined();
		expect(await handler.complete('', { cwd: '/tmp' })).toEqual([]);
	});
});

describe('pr:// handler', () => {
	it('spec：remote backing + lines 选择器 + 不可变', () => {
		const handler = new IdePrUrlHandler(makeCli());
		expect(handler.spec.backing).toBe('remote');
		expect(handler.spec.write).toBeUndefined();
	});

	it('单条渲染带 diff 指引注记', async () => {
		const prView = JSON.stringify({
			number: 9,
			title: 'Add feature',
			state: 'OPEN',
			isDraft: false,
			author: { login: 'carol' },
			baseRefName: 'main',
			headRefName: 'feat/x',
			labels: [],
			body: 'description',
			comments: [],
		});
		const handler = new IdePrUrlHandler(makeCli({ respond: () => prView }));
		const resource = await handler.resolve(parseInternalUrl('pr://acme/app/9'), { cwd: '/tmp' });
		expect(resource.content).toContain('pr://acme/app/9');
		expect(resource.notes).toContain('Diff: pr://acme/app/9/diff');
	});

	it('diff 家族：list/all/slice 均经 CLI 拉取 unified diff', async () => {
		const handler = new IdePrUrlHandler(makeCli({ respond: () => DIFF_SAMPLE }));
		const list = await handler.resolve(parseInternalUrl('pr://acme/app/7/diff'), { cwd: '/tmp' });
		expect(list.content).toContain('src/a.ts');
		const all = await handler.resolve(parseInternalUrl('pr://acme/app/7/diff/all'), { cwd: '/tmp' });
		expect(all.content).toContain('+++ b/src/a.ts');
		const slice = await handler.resolve(parseInternalUrl('pr://acme/app/7/diff/2'), { cwd: '/tmp' });
		expect(slice.content).toContain('src/b.ts');
		expect(slice.content).not.toContain('src/a.ts');
	});

	it('CLI 失败：包装为 pr:// resolution failed', async () => {
		const handler = new IdePrUrlHandler(makeCli({ respond: () => undefined }));
		await expect(handler.resolve(parseInternalUrl('pr://acme/app/7'), { cwd: '/tmp' })).rejects.toThrow(
			/pr:\/\/ resolution failed/,
		);
	});
});

describe('缓存集成（注入内存门面）', () => {
	const prViewJson = JSON.stringify({
		number: 9,
		title: 'Add feature',
		state: 'OPEN',
		isDraft: false,
		author: { login: 'carol' },
		baseRefName: 'main',
		headRefName: 'feat/x',
		labels: [],
		body: 'description',
		comments: [],
	});

	it('单条：miss 后 fresh 直读（CLI 只调一次）+ 新鲜度注记', async () => {
		let calls = 0;
		const cli = makeCli({
			respond: () => {
				calls += 1;
				return prViewJson;
			},
		});
		const cache = makeMemoryCache();
		const handler = new IdeIssueUrlHandler(cli, cache);
		const first = await handler.resolve(parseInternalUrl('issue://acme/app/9'), { cwd: '/tmp' });
		expect(calls).toBe(1);
		expect(first.notes?.some((note) => note === 'Fetched live')).toBe(true);
		const second = await handler.resolve(parseInternalUrl('issue://acme/app/9'), { cwd: '/tmp' });
		expect(calls).toBe(1);
		expect(second.notes?.some((note) => note.startsWith('Cached:'))).toBe(true);
		expect(second.content).toContain('Add feature');
	});

	it('单条：stale 降级缓存行并前置 WARNING', async () => {
		const cli = makeCli({ respond: () => prViewJson });
		const warm = makeMemoryCache();
		await new IdeIssueUrlHandler(cli, warm).resolve(parseInternalUrl('issue://acme/app/9'), { cwd: '/tmp' });
		const staleCache = makeMemoryCache({ status: 'stale', fetchedAt: 1_000_000 });
		// info 复制 warm 行到 stale 门面（模拟软 TTL 过期）
		for (const [key, row] of warm.rows) staleCache.rows.set(key, row);
		const handler = new IdeIssueUrlHandler(makeCli({ respond: () => undefined }), staleCache);
		const resource = await handler.resolve(parseInternalUrl('issue://acme/app/9'), { cwd: '/tmp' });
		expect(resource.content).toContain('WARNING: Live GitHub refresh failed');
		expect(resource.content).toContain('Add feature');
		expect(resource.notes?.some((note) => note.startsWith('WARNING'))).toBe(true);
	});

	it('pr diff：miss 时代次可钉住；?at= 读钉住快照不触 CLI', async () => {
		let diffCalls = 0;
		const cli = makeCli({
			respond: (args) => {
				if (args.includes('diff')) {
					diffCalls += 1;
					return DIFF_SAMPLE;
				}
				return undefined;
			},
		});
		const cache = makeMemoryCache();
		const handler = new IdePrUrlHandler(cli, cache);
		const live = await handler.resolve(parseInternalUrl('pr://acme/app/7/diff'), { cwd: '/tmp' });
		expect(diffCalls).toBe(1);
		expect(live.notes?.some((note) => note.startsWith('Pin snapshot: pr://acme/app/7/diff?at='))).toBe(true);
		const pinned = await handler.resolve(parseInternalUrl('pr://acme/app/7/diff?at=1001'), { cwd: '/tmp' });
		expect(diffCalls).toBe(1);
		expect(pinned.content).toContain('src/a.ts');
		const pinnedSlice = await handler.resolve(parseInternalUrl('pr://acme/app/7/diff/2?at=1001'), { cwd: '/tmp' });
		expect(pinnedSlice.content).toContain('src/b.ts');
	});

	it('pr diff：钉住代次不存在显式报错', async () => {
		const handler = new IdePrUrlHandler(makeCli({ respond: () => DIFF_SAMPLE }), makeMemoryCache());
		await expect(handler.resolve(parseInternalUrl('pr://acme/app/7/diff?at=42'), { cwd: '/tmp' })).rejects.toThrow(
			/is not available/,
		);
	});
});
