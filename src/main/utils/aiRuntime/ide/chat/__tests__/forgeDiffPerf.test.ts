/**
 * @jest-environment node
 */
// info Forge diff 性能改造专项：10k 文件解析、字节上限摘要回退、head SHA 单飞、解析/写回回退

jest.mock('better-sqlite3', () => {
	const helper = jest.requireActual<typeof import('./helpers/forgeSqliteFake')>('./helpers/forgeSqliteFake');
	return helper.createFakeBetterSqlite3();
});

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { FakeDatabase } from './helpers/forgeSqliteFake';
import { defaultForgeCache, getOrFetchView, getRetainedGeneration, resetForgeCacheForTests } from '../ideForgeCacheCore';
import { parseUnifiedDiff, type ForgeDiffFile } from '../ideForgeDiffParseCore';
import { resetForgePrDiffCoreForTests, resolvePrDiffView, resolvePrHeadSha } from '../ideForgePrDiffCore';
import { fetchAndPersistPrDiff } from '../ideForgePrDiffFetchCore';
import type { ForgeCli } from '../ideForgeCliCore';
import {
	overrideForgeDiffInlinePersistForTest,
	overrideForgeDiffWorkerEntryForTest,
	parseAndPersistForgeDiff,
} from '../forgeDiffWorker/forgeDiffWorkerClient';

/** 临时夹具目录 */
let fixtureDir = '';

/** 写一个 worker 夹具脚本 */
function writeWorkerFixture(name: string, body: string): string {
	const file = path.join(fixtureDir, name);
	writeFileSync(file, body, 'utf8');
	return file;
}

/** 生成 10k 文件的 unified diff（每个文件 1 个 hunk） */
function buildTenThousandFileDiff(): string {
	const lines: string[] = [];
	for (let index = 0; index < 10_000; index += 1) {
		lines.push(`diff --git a/src/f${index}.ts b/src/f${index}.ts`);
		lines.push('--- a/src/f' + `${index}.ts`);
		lines.push('+++ b/src/f' + `${index}.ts`);
		lines.push('@@ -1 +1 @@');
		lines.push('-old');
		lines.push('+new');
	}
	return `${lines.join('\n')}\n`;
}

/** 构造 PR 文件级 API 响应（按页返回，支持 10k 文件摘要场景） */
function makeFilesApiResponder(fileCount: number): (args: readonly string[]) => string | undefined {
	return (args) => {
		if (args[0] === 'api' && args.some((value) => value.endsWith('/files'))) {
			const pageArg = args.find((value) => value.startsWith('page=')) ?? 'page=1';
			const page = Number.parseInt(pageArg.slice('page='.length), 10) || 1;
			const start = (page - 1) * 100;
			const count = Math.max(0, Math.min(100, fileCount - start));
			return JSON.stringify(
				Array.from({ length: count }, (_unused, index) => ({
					filename: `src/f${start + index}.ts`,
					status: 'modified',
					additions: 2,
					deletions: 1,
				})),
			);
		}
		if (args[0] === 'api' && args.some((value) => value.endsWith('/pulls/7'))) {
			return JSON.stringify({ changed_files: fileCount });
		}
		return undefined;
	};
}

/** 记录调用并返回预设输出的 CLI */
function makeCli(respond: (args: readonly string[]) => string | undefined): ForgeCli {
	return {
		available: () => true,
		run: async (args) => {
			const output = respond(args);
			if (output === undefined) throw new Error(`gh failed: no response for ${args.join(' ')}`);
			return output;
		},
	};
}

describe('forge diff 性能改造', () => {
	/** 原始令牌环境 */
	const originalToken = process.env.GH_TOKEN;

	beforeAll(() => {
		fixtureDir = mkdtempSync(path.join(os.tmpdir(), 'forge-diff-perf-'));
	});

	beforeEach(() => {
		process.env.GH_TOKEN = 'forge-diff-perf-token';
		FakeDatabase.resetSharedState();
		resetForgeCacheForTests(path.join(fixtureDir, 'forge-cache.sqlite'));
		resetForgePrDiffCoreForTests();
		overrideForgeDiffWorkerEntryForTest(null);
		overrideForgeDiffInlinePersistForTest(null);
	});

	afterEach(() => {
		overrideForgeDiffWorkerEntryForTest(null);
		overrideForgeDiffInlinePersistForTest(null);
	});

	afterAll(() => {
		if (originalToken === undefined) delete process.env.GH_TOKEN;
		else process.env.GH_TOKEN = originalToken;
		rmSync(fixtureDir, { recursive: true, force: true });
	});

	it('10k 文件 diff：解析出 10000 个切片且行界正确', () => {
		const payload = parseUnifiedDiff(buildTenThousandFileDiff());
		expect(payload.files).toHaveLength(10_000);
		expect(payload.files[0]?.path).toBe('src/f0.ts');
		expect(payload.files[9_999]?.path).toBe('src/f9999.ts');
		expect(payload.files[9_999]?.additions).toBe(1);
		expect(payload.files[9_999]?.deletions).toBe(1);
		expect(payload.files[9_999]?.endLine).toBe(payload.lines.length);
	});

	it('10k 文件 diff：worker 不可用时同进程解析并写回（回退）', async () => {
		const unified = buildTenThousandFileDiff();
		overrideForgeDiffWorkerEntryForTest(path.join(fixtureDir, 'missing-worker.cjs'));
		const writes: Array<{ payloadJson: string; rendered: string }> = [];
		const outcome = await parseAndPersistForgeDiff({
			source: { kind: 'text', text: unified },
			cacheWrite: {
				dbPath: path.join(fixtureDir, 'fallback.sqlite'),
				authKey: 'account-a',
				repo: 'acme/app',
				kind: 'pr-diff',
				number: 7,
				includeComments: false,
				fetchedAt: 1_000,
			},
			inlinePersist: (payloadJson, rendered) => {
				writes.push({ payloadJson, rendered });
				return true;
			},
		});
		expect(outcome.usedWorker).toBe(false);
		expect(outcome.files).toHaveLength(10_000);
		expect(outcome.wrote).toBe(true);
		expect(writes).toHaveLength(1);
		expect(writes[0]?.rendered).toBe(unified);
	});

	it('worker 写回失败：客户端回退同进程写回', async () => {
		overrideForgeDiffWorkerEntryForTest(
			writeWorkerFixture(
				'no-write.cjs',
				"const { parentPort, workerData } = require('node:worker_threads');\nparentPort.postMessage({ ok: true, files: [], wrote: false, renderedLength: String(workerData.source.text || '').length });\n",
			),
		);
		let inlineCalls = 0;
		const outcome = await parseAndPersistForgeDiff({
			source: { kind: 'text', text: 'diff --git a/a.ts b/a.ts\n+1\n' },
			// info 强制走 worker：默认阈值下小文本不会切线程
			thresholdChars: 1,
			cacheWrite: {
				dbPath: path.join(fixtureDir, 'no-write.sqlite'),
				authKey: 'account-a',
				repo: 'acme/app',
				kind: 'pr-diff',
				number: 8,
				includeComments: false,
				fetchedAt: 2_000,
			},
			inlinePersist: () => {
				inlineCalls += 1;
				return true;
			},
		});
		expect(outcome.usedWorker).toBe(true);
		expect(outcome.wrote).toBe(true);
		expect(inlineCalls).toBe(1);
	});

	it('字节上限：流式超限直接回退文件级摘要（不保留超大正文）', async () => {
		const responder = makeFilesApiResponder(10);
		const cli: ForgeCli = {
			available: () => true,
			run: async (args) => {
				const output = responder(args);
				if (output === undefined) throw new Error(`gh failed: no response for ${args.join(' ')}`);
				return output;
			},
			streamToFile: async (_args, options) => {
				writeFileSync(options.filePath, 'x'.repeat(64), 'utf8');
				return { bytes: 64, truncated: true };
			},
		};
		const result = await fetchAndPersistPrDiff({
			cli,
			cwd: '/tmp',
			repo: 'acme/app',
			number: 7,
			maxBytes: 32,
		});
		expect(result.files).toHaveLength(10);
		expect(result.files[0]?.changeType).toBe('modified');
		expect(result.degraded).toContain('file-level summary');
		expect(result.rendered.length).toBeLessThan(4_000);
	});

	it('10k 文件 PR：超限摘要回退不受 3000 文件上限拦截', async () => {
		const responder = makeFilesApiResponder(10_000);
		const cli: ForgeCli = {
			available: () => true,
			run: async (args) => {
				const output = responder(args);
				if (output === undefined) throw new Error(`gh failed: no response for ${args.join(' ')}`);
				return output;
			},
			streamToFile: async () => ({ bytes: 64, truncated: true }),
		};
		const result = await fetchAndPersistPrDiff({
			cli,
			cwd: '/tmp',
			repo: 'acme/app',
			number: 7,
			maxBytes: 1,
		});
		expect(result.files).toHaveLength(10_000);
		expect(result.files[0]?.path).toBe('src/f0.ts');
		expect(result.files[9_999]?.path).toBe('src/f9999.ts');
		expect(result.degraded).toContain('file-level summary');
	});

	it('head SHA：并发解析只触发一次 view 调用', async () => {
		let calls = 0;
		const cli = makeCli((args) => {
			if (args[0] === 'pr' && args[1] === 'view') {
				calls += 1;
				return JSON.stringify({ headRefOid: 'head-sha-1' });
			}
			return undefined;
		});
		const [first, second] = await Promise.all([
			resolvePrHeadSha({ cli, repo: 'acme/app', number: 7, cwd: '/tmp', now: 1_000 }),
			resolvePrHeadSha({ cli, repo: 'acme/app', number: 7, cwd: '/tmp', now: 1_001 }),
		]);
		expect(first).toBe('head-sha-1');
		expect(second).toBe('head-sha-1');
		expect(calls).toBe(1);
	});

	it('缓存单飞：同 dedupeKey 并发只抓取一次', async () => {
		let calls = 0;
		const fetchFresh = async () => {
			calls += 1;
			await new Promise((resolve) => setImmediate(resolve));
			return { rendered: 'diff', payload: { files: [] } };
		};
		const options = {
			repo: 'acme/app',
			kind: 'pr-diff' as const,
			number: 7,
			includeComments: false,
			authKey: 'account-a',
			dedupeKey: 'pr-diff|acme/app|7|head-sha-1',
			fetchFresh,
			now: 1_000,
		};
		const [first, second] = await Promise.all([
			getOrFetchView(options),
			getOrFetchView({ ...options }),
		]);
		expect(calls).toBe(1);
		expect(first.status).toBe('miss');
		expect(second.status).toBe('miss');
		expect(first.fetchedAt).toBe(second.fetchedAt);
	});

	it('PR diff 快照：同 head SHA 并发只写一代快照', async () => {
		let diffCalls = 0;
		const cli = makeCli((args) => {
			if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ headRefOid: 'head-sha-2' });
			if (args[0] === 'pr' && args[1] === 'diff') {
				diffCalls += 1;
				return 'diff --git a/a.ts b/a.ts\n@@ -1 +1 @@\n-a\n+b\n';
			}
			return undefined;
		});
		// info 用真实缓存门面（SQLite 走 jest 内存替身）
		const options = {
			cache: defaultForgeCache,
			cli,
			repo: 'acme/app',
			number: 9,
			cwd: '/tmp',
			now: 1_000,
		};
		const [first, second] = await Promise.all([resolvePrDiffView(options), resolvePrDiffView({ ...options })]);
		expect(diffCalls).toBe(1);
		expect(first.lookup.status).toBe('miss');
		expect(second.lookup.status).toBe('miss');
		expect(first.snapshotQuery).toBeDefined();
		expect(second.snapshotQuery).toBe(first.snapshotQuery);
		expect(FakeDatabase.sharedState.generations.size).toBe(1);
		const pinned = getRetainedGeneration<ForgeDiffFile[]>('acme/app', 'pr-diff', 9, first.lookup.fetchedAt);
		expect(pinned?.payload).toHaveLength(1);
	});
});
