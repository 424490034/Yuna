import { parseInternalUrl } from './ideUrlParseCore';
import {
	IdeIssueUrlHandler,
	IdePrUrlHandler,
	buildSyntheticDiffSection,
	dropJsonField,
	formatSyntheticDiffPath,
	ghJsonErrorNamesField,
	isPrDiffTooLargeError,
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
			const fresh = await opts.fetchFresh({
				enabled: false,
				authKey: null,
				dbPath: null,
				repo: opts.repo,
				kind: opts.kind,
				number: opts.number,
				includeComments: opts.includeComments,
				now: Date.now(),
			});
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

	it('parseUnifiedDiff：引号包裹转义路径头识别为单文件切片', () => {
		const unified = [
			'diff --git "a/src/a b.ts" "b/src/a b.ts"',
			'--- "a/src/a b.ts"',
			'+++ "b/src/a b.ts"',
			'@@ -1 +1 @@',
			'-x',
			'+y',
			'',
		].join('\n');
		const payload = parseUnifiedDiff(unified);
		expect(payload.files).toHaveLength(1);
		expect(payload.files[0]?.path).toBe('src/a b.ts');
		expect(payload.files[0]?.additions).toBe(1);
		expect(payload.files[0]?.deletions).toBe(1);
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

describe('gh --json 旧版本回退', () => {
	it('ghJsonErrorNamesField：只认 Unknown JSON field 且指向目标字段', () => {
		expect(ghJsonErrorNamesField(new Error('gh failed: Unknown JSON field: "stateReason"'), 'stateReason')).toBe(true);
		expect(ghJsonErrorNamesField(new Error("gh failed: Unknown JSON field: 'stateReason'"), 'stateReason')).toBe(true);
		expect(ghJsonErrorNamesField(new Error('gh failed: Unknown JSON field: "title"'), 'stateReason')).toBe(false);
		expect(ghJsonErrorNamesField(new Error('gh failed: authentication error'), 'stateReason')).toBe(false);
		expect(ghJsonErrorNamesField('not-an-error', 'stateReason')).toBe(false);
	});

	it('dropJsonField：剔除字段或返回 undefined', () => {
		expect(dropJsonField(['issue', 'view', '1', '--json', 'number,stateReason,url'], 'stateReason')).toEqual([
			'issue',
			'view',
			'1',
			'--json',
			'number,url',
		]);
		expect(dropJsonField(['issue', 'view', '1', '--json', 'number,url'], 'stateReason')).toBeUndefined();
		expect(dropJsonField(['issue', 'view', '1'], 'stateReason')).toBeUndefined();
	});

	it('stateReason 不被识别：剔除字段重试成功并渲染其余字段', async () => {
		const seen: string[][] = [];
		const retryPayload = JSON.stringify({
			number: 7,
			title: 'Bug title',
			state: 'CLOSED',
			author: { login: 'alice' },
			labels: [],
			createdAt: '2026-01-01',
			updatedAt: '2026-01-02',
			url: 'https://github.com/acme/app/issues/7',
			body: 'Steps',
			comments: [],
		});
		const cli = makeCli({
			respond: (args) => {
				seen.push([...args]);
				const jsonFields = args[args.length - 1] ?? '';
				if (jsonFields.includes('stateReason')) throw new Error('gh failed: Unknown JSON field: "stateReason"');
				return retryPayload;
			},
		});
		const resource = await new IdeIssueUrlHandler(cli, makeMemoryCache()).resolve(parseInternalUrl('issue://acme/app/7'), {
			cwd: '/tmp',
		});
		expect(seen).toHaveLength(2);
		expect(seen[0]?.[seen[0].length - 1]).toContain('stateReason');
		expect(seen[1]?.[seen[1].length - 1]).not.toContain('stateReason');
		expect(resource.content).toContain('- URL: https://github.com/acme/app/issues/7');
		expect(resource.content).not.toContain('- State reason:');
	});
});

describe('issue 详情增强', () => {
	/** 含 URL 与状态原因的 issue 详情 */
	const ISSUE_DETAIL_JSON = JSON.stringify({
		number: 7,
		title: 'Bug title',
		state: 'CLOSED',
		stateReason: 'not_planned',
		author: { login: 'alice' },
		labels: [{ name: 'bug' }],
		createdAt: '2026-01-01',
		updatedAt: '2026-01-02',
		url: 'https://github.com/acme/app/issues/7',
		body: 'Steps to reproduce',
		comments: [{ author: { login: 'bob' }, body: 'reproduced', createdAt: '2026-01-03' }],
	});

	it('渲染 URL 行与状态原因，并以 source_url 注记溯源', async () => {
		const handler = new IdeIssueUrlHandler(makeCli({ respond: () => ISSUE_DETAIL_JSON }), makeMemoryCache());
		const resource = await handler.resolve(parseInternalUrl('issue://acme/app/7'), { cwd: '/tmp' });
		expect(resource.content).toContain('- State reason: not_planned');
		expect(resource.content).toContain('- URL: https://github.com/acme/app/issues/7');
		expect(resource.notes).toContain('Source page: https://github.com/acme/app/issues/7');
	});
});

describe('pr 详情增强', () => {
	/** 含 URL/评审决议/合并状态/文件/评审的 PR 详情 */
	const PR_RICH_JSON = JSON.stringify({
		number: 9,
		title: 'Add feature',
		state: 'OPEN',
		isDraft: false,
		author: { login: 'carol' },
		baseRefName: 'main',
		headRefName: 'feat/x',
		labels: [],
		createdAt: '2026-01-01',
		updatedAt: '2026-01-02',
		url: 'https://github.com/acme/app/pull/9',
		reviewDecision: 'APPROVED',
		mergeStateStatus: 'CLEAN',
		files: [{ path: 'src/a.ts', changeType: 'MODIFIED', additions: 3, deletions: 1 }],
		reviews: [
			{
				author: { login: 'dave' },
				state: 'APPROVED',
				submittedAt: '2026-01-03',
				commit: { oid: 'abcdef1234567890' },
				body: 'lgtm',
			},
		],
		body: 'description',
		comments: [],
	});

	/** gh api 单条行内评审评论 */
	const REVIEW_COMMENT_ITEM = JSON.stringify({
		id: 42,
		user: { login: 'erin' },
		body: 'nit',
		created_at: '2026-01-04',
		path: 'src/a.ts',
		line: 10,
		side: 'RIGHT',
		in_reply_to_id: 7,
		html_url: 'https://github.com/acme/app/pull/9#discussion_r42',
	});

	/** 渲染 URL/评审决议/合并状态/文件预览/Reviews/行内评审评论 */
	it('单条渲染六类增强字段', async () => {
		const apiSeen: string[][] = [];
		const cli = makeCli({
			respond: (args) => {
				if (args[0] === 'api') {
					apiSeen.push([...args]);
					return `[${REVIEW_COMMENT_ITEM}]`;
				}
				return PR_RICH_JSON;
			},
		});
		const resource = await new IdePrUrlHandler(cli, makeMemoryCache()).resolve(parseInternalUrl('pr://acme/app/9'), {
			cwd: '/tmp',
		});
		expect(resource.content).toContain('- URL: https://github.com/acme/app/pull/9');
		expect(resource.content).toContain('- Review decision: APPROVED');
		expect(resource.content).toContain('- Merge state: CLEAN');
		expect(resource.content).toContain('## Files (1)');
		expect(resource.content).toContain('- src/a.ts [MODIFIED] (+3 -1)');
		expect(resource.content).toContain('## Reviews (1)');
		expect(resource.content).toContain('### @dave - 2026-01-03 [APPROVED]');
		expect(resource.content).toContain('Commit: abcdef12');
		expect(resource.content).toContain('## Review Comments (1)');
		expect(resource.content).toContain('Location: src/a.ts:10');
		expect(resource.content).toContain('Side: RIGHT');
		expect(resource.content).toContain('Reply to: 7');
		expect(resource.content).toContain('URL: https://github.com/acme/app/pull/9#discussion_r42');
		expect(apiSeen).toHaveLength(1);
		expect(apiSeen[0]).toEqual(
			expect.arrayContaining(['api', '--method', 'GET', '/repos/acme/app/pulls/9/comments', 'per_page=100', 'page=1']),
		);
	});

	it('comments=0：抑制评审与评论段，且不发起 gh api 拉取', async () => {
		let apiCalls = 0;
		const cli = makeCli({
			respond: (args) => {
				if (args[0] === 'api') {
					apiCalls += 1;
					return '[]';
				}
				return PR_RICH_JSON;
			},
		});
		const resource = await new IdePrUrlHandler(cli, makeMemoryCache()).resolve(
			parseInternalUrl('pr://acme/app/9?comments=0'),
			{ cwd: '/tmp' },
		);
		expect(apiCalls).toBe(0);
		expect(resource.content).not.toContain('## Reviews');
		expect(resource.content).not.toContain('## Review Comments');
		expect(resource.content).not.toContain('## Comments');
		expect(resource.content).toContain('## Files (1)');
	});

	it('文件预览：前 50 条 + 省略计数', async () => {
		const files = Array.from({ length: 55 }, (_, index) => ({
			path: `src/f${index}.ts`,
			changeType: 'MODIFIED',
			additions: 1,
			deletions: 0,
		}));
		const payload = JSON.stringify({ ...JSON.parse(PR_RICH_JSON), files });
		const cli = makeCli({
			respond: (args) => (args[0] === 'api' ? '[]' : payload),
		});
		const resource = await new IdePrUrlHandler(cli, makeMemoryCache()).resolve(parseInternalUrl('pr://acme/app/9'), {
			cwd: '/tmp',
		});
		expect(resource.content).toContain('## Files (55)');
		expect(resource.content).toContain('src/f49.ts');
		expect(resource.content).toContain('[…5 files elided…]');
		expect(resource.content).not.toContain('src/f50.ts');
	});

	it('分页拉取：满页即使含坏项也继续翻页（坏项只跳过不截断）', async () => {
		const pageOne = Array.from({ length: 100 }, (_, index) =>
			index === 50 ? { user: { login: 'x' }, body: 'missing-id' } : { id: 1000 + index, user: { login: 'x' }, body: `c${index}` },
		);
		const pageTwo = [{ id: 2000, user: { login: 'y' }, body: 'second-page' }];
		const apiSeen: string[][] = [];
		const cli = makeCli({
			respond: (args) => {
				if (args[0] === 'api') {
					apiSeen.push([...args]);
					return JSON.stringify(args.includes('page=1') ? pageOne : pageTwo);
				}
				return PR_RICH_JSON;
			},
		});
		const resource = await new IdePrUrlHandler(cli, makeMemoryCache()).resolve(parseInternalUrl('pr://acme/app/9'), {
			cwd: '/tmp',
		});
		expect(apiSeen).toHaveLength(2);
		expect(resource.content).toContain('## Review Comments (100)');
		expect(resource.content).toContain('c0');
		expect(resource.content).toContain('second-page');
		expect(resource.content).not.toContain('missing-id');
	});

	it('行内评审评论拉取失败：降级为不可用段而非整体失败', async () => {
		const cli = makeCli({ respond: () => PR_RICH_JSON });
		const resource = await new IdePrUrlHandler(cli, makeMemoryCache()).resolve(parseInternalUrl('pr://acme/app/9'), {
			cwd: '/tmp',
		});
		expect(resource.content).toContain('## Review Comments');
		expect(resource.content).toContain('_(unavailable:');
		expect(resource.content).toContain('- Review decision: APPROVED');
	});
});

describe('大 PR diff 降级回退', () => {
	/** 聚合 diff 超限错误（gh CLI 包装后的消息形态） */
	const TOO_LARGE_ERROR = 'gh failed: HTTP 406: https://api.github.com/repos/acme/app/pulls/7/diff - Diff is too large';

	/** 文件级 API 条目：带 patch 与无 patch（二进制） */
	const FILES_WITH_BINARY = [
		{ filename: 'src/a.ts', status: 'modified', additions: 1, deletions: 1, patch: '@@ -1 +1 @@\n-old\n+new' },
		{ filename: 'assets/logo.png', status: 'added', additions: 0, deletions: 0 },
	];

	it('isPrDiffTooLargeError：HTTP 406 / 行数上限 / too_large 识别，其余不误判', () => {
		expect(isPrDiffTooLargeError(new Error('gh failed: HTTP 406: Diff is too large'))).toBe(true);
		expect(isPrDiffTooLargeError(new Error('gh failed: exceeded the maximum number of lines'))).toBe(true);
		expect(isPrDiffTooLargeError(new Error('gh failed: validation failed: too_large'))).toBe(true);
		expect(isPrDiffTooLargeError(new Error('gh failed: authentication error'))).toBe(false);
		expect(isPrDiffTooLargeError('not-an-error')).toBe(false);
	});

	it('buildSyntheticDiffSection：有 patch 合成头；无 patch 打标记；缺 filename 返回 undefined', () => {
		const withPatch = buildSyntheticDiffSection({
			filename: 'src/a.ts',
			status: 'modified',
			additions: 1,
			deletions: 1,
			patch: '@@ -1 +1 @@',
		});
		expect(withPatch).toBe(['diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts', '@@ -1 +1 @@'].join('\n'));
		const without = buildSyntheticDiffSection({ filename: 'assets/logo.png', status: 'added', additions: 3, deletions: 0 });
		expect(without).toContain('new file mode 100644');
		expect(without).toContain('* patch unavailable (binary or too large); additions 3, deletions 0');
		expect(buildSyntheticDiffSection({})).toBeUndefined();
	});

	it('formatSyntheticDiffPath：普通路径原样；含空白/控制字符引号包裹转义', () => {
		expect(formatSyntheticDiffPath('a/', 'src/a.ts')).toBe('a/src/a.ts');
		expect(formatSyntheticDiffPath('a/', 'src/a b.ts')).toBe('"a/src/a b.ts"');
		expect(formatSyntheticDiffPath('b/', 'src/a"b.ts')).toBe('"b/src/a\\"b.ts"');
	});

	it('pr diff：聚合接口超限降级文件级 API（重组 + 无 patch 标记 + 缓存复用）', async () => {
		const seen: string[][] = [];
		const cli = makeCli({
			respond: (args) => {
				// info head SHA 是内部元数据调用，不计入 diff 抓取形态断言
				if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ headRefOid: 'head-7' });
				seen.push([...args]);
				if (args[0] === 'pr') throw new Error(TOO_LARGE_ERROR);
				if (args[0] === 'api' && args.some((a) => a.endsWith('/pulls/7/files'))) return JSON.stringify(FILES_WITH_BINARY);
				if (args[0] === 'api' && args.some((a) => a.endsWith('/pulls/7'))) return JSON.stringify({ changed_files: 2 });
				return undefined;
			},
		});
		const handler = new IdePrUrlHandler(cli, makeMemoryCache());
		const list = await handler.resolve(parseInternalUrl('pr://acme/app/7/diff'), { cwd: '/tmp' });
		expect(list.content).toContain('src/a.ts');
		expect(list.content).toContain('assets/logo.png');
		const all = await handler.resolve(parseInternalUrl('pr://acme/app/7/diff/all'), { cwd: '/tmp' });
		expect(all.content).toContain('diff --git a/src/a.ts b/src/a.ts');
		expect(all.content).toContain('--- a/src/a.ts');
		expect(all.content).toContain('+++ b/src/a.ts');
		expect(all.content).toContain('* patch unavailable (binary or too large); additions 0, deletions 0');
		const slice = await handler.resolve(parseInternalUrl('pr://acme/app/7/diff/2'), { cwd: '/tmp' });
		expect(slice.content).toContain('patch unavailable');
		// info CLI 形态：先聚合后文件级（meta + files）；回退结果经缓存，后续解析不再触 CLI
		expect(seen[0]).toEqual(['pr', 'diff', '7', '--repo', 'acme/app']);
		expect(seen[1]).toEqual(['api', '--method', 'GET', '/repos/acme/app/pulls/7']);
		expect(seen[2]).toEqual(['api', '--method', 'GET', '/repos/acme/app/pulls/7/files', '-F', 'per_page=100', '-F', 'page=1']);
		expect(seen).toHaveLength(3);
	});

	it('pr diff：enterprise host 仓库回退走 --hostname', async () => {
		const seen: string[][] = [];
		const cli = makeCli({
			respond: (args) => {
				// info head SHA 是内部元数据调用，不计入 diff 抓取形态断言
				if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ headRefOid: 'head-3' });
				seen.push([...args]);
				if (args[0] === 'pr') throw new Error(TOO_LARGE_ERROR);
				if (args[0] === 'api' && args.includes('/repos/acme/app/pulls/3/files')) return '[]';
				if (args[0] === 'api' && args.includes('/repos/acme/app/pulls/3')) return JSON.stringify({ changed_files: 0 });
				return undefined;
			},
		});
		const handler = new IdePrUrlHandler(cli, makeMemoryCache());
		const list = await handler.resolve(parseInternalUrl('pr://ghe.example.com/acme/app/3/diff'), { cwd: '/tmp' });
		expect(seen[1]).toEqual(['api', '--hostname', 'ghe.example.com', '--method', 'GET', '/repos/acme/app/pulls/3']);
		expect(seen[2]).toEqual([
			'api',
			'--hostname',
			'ghe.example.com',
			'--method',
			'GET',
			'/repos/acme/app/pulls/3/files',
			'-F',
			'per_page=100',
			'-F',
			'page=1',
		]);
		expect(list.content).toContain('_No file changes._');
	});

	it('pr diff：文件级 API 满页继续翻页，跨页文件全部重组', async () => {
		const pageOne = Array.from({ length: 100 }, (_, index) => ({
			filename: `src/f${index}.ts`,
			status: 'modified',
			additions: 1,
			deletions: 0,
			patch: '@@ -0,0 +1 @@\n+x',
		}));
		const pageTwo = [{ filename: 'src/last.ts', status: 'modified', additions: 1, deletions: 0, patch: '@@ -0,0 +1 @@\n+y' }];
		const seen: string[][] = [];
		const cli = makeCli({
			respond: (args) => {
				seen.push([...args]);
				if (args[0] === 'pr') throw new Error(TOO_LARGE_ERROR);
				if (args[0] === 'api' && args.some((a) => a.endsWith('/pulls/7/files'))) {
					return JSON.stringify(args.includes('page=1') ? pageOne : pageTwo);
				}
				if (args[0] === 'api') return JSON.stringify({ changed_files: 101 });
				return undefined;
			},
		});
		const handler = new IdePrUrlHandler(cli, makeMemoryCache());
		const list = await handler.resolve(parseInternalUrl('pr://acme/app/7/diff'), { cwd: '/tmp' });
		expect(list.content).toContain('101 files');
		expect(list.content).toContain('src/f99.ts');
		expect(list.content).toContain('src/last.ts');
		const fileCalls = seen.filter((args) => args.some((a) => a.endsWith('/pulls/7/files')));
		expect(fileCalls).toHaveLength(2);
		expect(fileCalls[0]).toContain('page=1');
		expect(fileCalls[1]).toContain('page=2');
	});

	it('pr diff：文件数超过上限显式报错且不发起 files 分页', async () => {
		const seen: string[][] = [];
		const cli = makeCli({
			respond: (args) => {
				seen.push([...args]);
				if (args[0] === 'pr') throw new Error(TOO_LARGE_ERROR);
				if (args[0] === 'api') return JSON.stringify({ changed_files: 3001 });
				return undefined;
			},
		});
		const handler = new IdePrUrlHandler(cli, makeMemoryCache());
		await expect(handler.resolve(parseInternalUrl('pr://acme/app/7/diff'), { cwd: '/tmp' })).rejects.toThrow(/3000-file limit/);
		expect(seen.some((args) => args.some((a) => a.endsWith('/pulls/7/files')))).toBe(false);
	});

	it('pr diff：普通 CLI 失败不触发文件级回退', async () => {
		let apiCalls = 0;
		const cli = makeCli({
			respond: (args) => {
				if (args[0] === 'api') {
					apiCalls += 1;
					return '[]';
				}
				throw new Error('gh failed: authentication error');
			},
		});
		const handler = new IdePrUrlHandler(cli, makeMemoryCache());
		await expect(handler.resolve(parseInternalUrl('pr://acme/app/7/diff'), { cwd: '/tmp' })).rejects.toThrow(/authentication error/);
		expect(apiCalls).toBe(0);
	});
});
