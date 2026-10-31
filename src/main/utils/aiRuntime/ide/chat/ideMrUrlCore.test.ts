import { parseInternalUrl } from './ideUrlParseCore';
import { IdeMrUrlHandler, parseMrUrl, type ParsedMrUrl } from './ideMrUrlCore';
import { IdePrUrlHandler, type ForgeCli } from './ideIssuePrUrlCore';
import type { ForgeCacheApi, ForgeCacheLookupOptions } from './ideForgeCacheCore';

/** 测试缓存门面：首查 miss 后 fresh（不触 SQLite） */
function makeCountingCache(): ForgeCacheApi & { calls: number } {
	const rows = new Map<string, { rendered: string; payload: unknown; fetchedAt: number }>();
	let seq = 2_000;
	return {
		calls: 0,
		async getOrFetchView<T>(opts: ForgeCacheLookupOptions<T>) {
			this.calls += 1;
			const key = `${opts.repo}|${opts.kind}|${opts.number}`;
			const cached = rows.get(key);
			if (cached) return { rendered: cached.rendered, payload: cached.payload as T, status: 'fresh', fetchedAt: cached.fetchedAt };
			const fresh = await opts.fetchFresh();
			const fetchedAt = (seq += 1);
			rows.set(key, { rendered: fresh.rendered, payload: fresh.payload, fetchedAt });
			return { ...fresh, status: 'miss', fetchedAt };
		},
		retainGeneration: () => null,
		getRetainedGeneration: () => null,
	};
}

/** 测试 CLI（记录调用参数；可指定不可用/失败） */
function makeCli(options?: { available?: boolean; unified?: string; fail?: boolean }): ForgeCli & { seen: string[][] } {
	const seen: string[][] = [];
	return {
		seen,
		available: () => options?.available ?? true,
		run: async (args) => {
			seen.push([...args]);
			if (options?.fail) throw new Error('glab failed: boom');
			return options?.unified ?? 'diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n+b\n';
		},
	};
}

/** 断言解析形态的便捷函数 */
function expectMr(input: string, expected: Partial<ParsedMrUrl>): void {
	expect(parseMrUrl(parseInternalUrl(input))).toMatchObject(expected);
}

describe('parseMrUrl', () => {
	it('短形：iid + diff 三模式', () => {
		expectMr('mr://12/diff', { iid: 12, mode: 'list' });
		expectMr('mr://12/diff/all', { iid: 12, mode: 'all' });
		expectMr('mr://12/diff/3', { iid: 12, mode: 'slice', index: 3 });
	});

	it('长形：host + 嵌套 group + project + iid', () => {
		expectMr('mr://gitlab.example.com/group/sub/proj/5/diff', {
			project: 'gitlab.example.com/group/sub/proj',
			iid: 5,
			mode: 'list',
		});
		expectMr('mr://gitlab.example.com/group/proj/5/diff/all', {
			project: 'gitlab.example.com/group/proj',
			iid: 5,
			mode: 'all',
		});
	});

	it('非法形态报错（缺 diff 段 / 非法 iid / 非法 sub）', () => {
		expect(() => parseMrUrl(parseInternalUrl('mr://12'))).toThrow(/Invalid mr:\/\/ URL/);
		expect(() => parseMrUrl(parseInternalUrl('mr://gitlab.example.com/group/proj/nope/diff'))).toThrow(/Invalid mr:\/\/ URL/);
		expect(() => parseMrUrl(parseInternalUrl('mr://12/diff/x'))).toThrow(/diff sub-path/);
	});
});

describe('mr:// handler', () => {
	it('spec：remote backing + lines 选择器 + 不可变 + 无 write', () => {
		const handler = new IdeMrUrlHandler(makeCli());
		expect(handler.spec.backing).toBe('remote');
		expect(handler.spec.selectors).toBe('lines');
		expect(handler.spec.immutable).toBe(true);
		expect(handler.spec.write).toBeUndefined();
	});

	it('长形 diff：经 glab mr diff --repo 渲染文件清单', async () => {
		const cli = makeCli();
		const handler = new IdeMrUrlHandler(cli);
		const resource = await handler.resolve(parseInternalUrl('mr://gitlab.example.com/group/proj/5/diff'), { cwd: '/tmp' });
		expect(resource.content).toContain('x.ts');
		expect(resource.content).toContain('mr://gitlab.example.com/group/proj/5/diff/1');
		expect(cli.seen[0]).toEqual(
			expect.arrayContaining(['mr', 'diff', '5', '--repo', 'gitlab.example.com/group/proj']),
		);
	});

	it('slice 模式：仅该文件 diff 段', async () => {
		const unified = [
			'diff --git a/a.ts b/a.ts',
			'--- a/a.ts',
			'+++ b/a.ts',
			'@@ -1 +1 @@',
			'-a',
			'+b',
			'diff --git a/b.ts b/b.ts',
			'--- a/b.ts',
			'+++ b/b.ts',
			'@@ -1 +1 @@',
			'-c',
			'+d',
			'',
		].join('\n');
		const handler = new IdeMrUrlHandler(makeCli({ unified }));
		const slice = await handler.resolve(parseInternalUrl('mr://gitlab.example.com/group/proj/5/diff/2'), { cwd: '/tmp' });
		expect(slice.content).toContain('b.ts');
		expect(slice.content).not.toContain('a.ts');
	});

	it('glab 不在 PATH：resolve 报可用性错误、promptDoc 不广告、complete 空', async () => {
		const handler = new IdeMrUrlHandler(makeCli({ available: false }));
		await expect(handler.resolve(parseInternalUrl('mr://1/diff'), { cwd: '/tmp' })).rejects.toThrow(/glab CLI not found on PATH/);
		expect(handler.promptDoc()).toBeUndefined();
		expect(await handler.complete('', { cwd: '/tmp' })).toEqual([]);
	});

	it('CLI 失败：包装为 mr:// diff resolution failed', async () => {
		const handler = new IdeMrUrlHandler(makeCli({ fail: true }));
		await expect(handler.resolve(parseInternalUrl('mr://gitlab.example.com/group/proj/5/diff'), { cwd: '/tmp' })).rejects.toThrow(
			/mr:\/\/ diff resolution failed/,
		);
	});
});

describe('mr:// 缓存与跨 scheme 一致性', () => {
	/** 双文件 unified diff 样本（与 pr:// 测试同源） */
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

	it('缓存：miss 后 fresh 直读（glab 只调一次）+ 新鲜度注记', async () => {
		let calls = 0;
		const cli = makeCli({
			unified: DIFF_SAMPLE,
		});
		const counting: ForgeCli = {
			available: () => true,
			run: async (args) => {
				calls += 1;
				return cli.run(args);
			},
		};
		const handler = new IdeMrUrlHandler(counting, makeCountingCache());
		const first = await handler.resolve(parseInternalUrl('mr://gitlab.example.com/group/proj/5/diff'), { cwd: '/tmp' });
		expect(calls).toBe(1);
		expect(first.notes?.some((note) => note === 'Fetched live')).toBe(true);
		const second = await handler.resolve(parseInternalUrl('mr://gitlab.example.com/group/proj/5/diff/all'), { cwd: '/tmp' });
		expect(calls).toBe(1);
		expect(second.notes?.some((note) => note.startsWith('Cached:'))).toBe(true);
		expect(second.content).toContain('+++ b/src/a.ts');
	});

	it('forge-diff 复用一致性：同一 diff 下 pr:// 与 mr:// 三态渲染同构', async () => {
		const prHandler = new IdePrUrlHandler(makeCli({ unified: DIFF_SAMPLE }), makeCountingCache());
		const mrHandler = new IdeMrUrlHandler(makeCli({ unified: DIFF_SAMPLE }), makeCountingCache());
		const prList = await prHandler.resolve(parseInternalUrl('pr://acme/app/7/diff'), { cwd: '/tmp' });
		const mrList = await mrHandler.resolve(parseInternalUrl('mr://gitlab.example.com/group/proj/7/diff'), { cwd: '/tmp' });
		// info 文件清单行与三态指引逐字同构（仅 scheme/标题不同）
		expect(mrList.content).toContain('1. src/a.ts  +1 -1  [modified]');
		expect(prList.content).toContain('1. src/a.ts  +1 -1  [modified]');
		expect(mrList.content).toContain('2. src/b.ts  +1 -0  [new]');
		const prAll = await prHandler.resolve(parseInternalUrl('pr://acme/app/7/diff/all'), { cwd: '/tmp' });
		const mrAll = await mrHandler.resolve(parseInternalUrl('mr://gitlab.example.com/group/proj/7/diff/all'), { cwd: '/tmp' });
		expect(prAll.content).toBe(mrAll.content);
		const prSlice = await prHandler.resolve(parseInternalUrl('pr://acme/app/7/diff/1'), { cwd: '/tmp' });
		const mrSlice = await mrHandler.resolve(parseInternalUrl('mr://gitlab.example.com/group/proj/7/diff/1'), { cwd: '/tmp' });
		expect(prSlice.content).toBe(mrSlice.content);
	});
});
