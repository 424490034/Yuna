/**
 * 原生适配层测试：根目录优先级、入口解析、缓存目录、能力探测与原生错误映射。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
	assertRepoCapabilities,
	assertVcsDiffCapabilities,
	assertVcsReadCapabilities,
	loadIdeNatives,
	mapNativeError,
	openPiVcsRepo,
	prepareIdeNativesDir,
	resetIdeNativesForTests,
	resolveIdeNativesEntry,
	resolveIdeNativesRoots,
	setIdeNativesModuleForTests,
	type PiCommitOptions,
	type PiReconciledCommit,
	type PiVcsGitDiscoverOptions,
	type PiVcsRepo,
} from '../ideNativesVcs';

/** 创建临时目录 */
function tempDir(): string {
	return fs.mkdtempSync(path.join(os.tmpdir(), 'ide-natives-vcs-'));
}

/** 在根目录下写入原生入口 */
function writeEntry(root: string): string {
	const entry = path.join(root, '@yuna-platform', 'ide-natives', 'native', 'index.js');
	fs.mkdirSync(path.dirname(entry), { recursive: true });
	fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}\n', 'utf8');
	fs.writeFileSync(entry, 'export const vcsGitDiscover = () => null;\n', 'utf8');
	return entry;
}

/** 构造带增量读取能力的最小仓库 */
function readRepoStub(overrides: Partial<PiVcsRepo> = {}): PiVcsRepo {
	return repoStub({
		logCommits: async () => [],
		treeEntryInfo: async () => null,
		readTreeDir: async () => [],
		readTreeBlob: async () => ({ data: Buffer.alloc(0), truncated: false }),
		...overrides,
	});
}

/** 构造带差异能力的最小仓库 */
function diffRepoStub(overrides: Partial<PiVcsRepo> = {}): PiVcsRepo {
	return repoStub({
		diffText: async () => '',
		numstat: async () => [],
		...overrides,
	});
}

/** 构造最小仓库能力 */
function repoStub(overrides: Partial<PiVcsRepo> = {}): PiVcsRepo {
	const unused = async (): Promise<never> => {
		throw new Error('unused');
	};
	return {
		commitReconciled: async (_message: string, _options: PiCommitOptions): Promise<PiReconciledCommit> =>
			unused(),
		diffBlobs: async () => unused(),
		operationKind: async () => null,
		readTreeKeepingSparse: async () => undefined,
		applyPatch: async () => undefined,
		...overrides,
	};
}

// info Jest 的 ESM VM 无法加载真实原生模块，真实加载由独立 Node/Electron 探针验证
const itDynamicImport = it.skip;

describe('ideNativesVcs 根目录', () => {
	it('按环境变量、resources、dist、vendor 的顺序解析', () => {
		const roots = resolveIdeNativesRoots({
			cwd: path.join('C:', 'app'),
			envRoot: path.join('C:', 'env-root'),
			resourcesPath: path.join('C:', 'resources'),
		});
		expect(roots).toEqual([
			path.join('C:', 'env-root'),
			path.join('C:', 'resources', 'ide', 'node_modules'),
			path.join('C:', 'app', 'build', 'ide', 'dist', 'node_modules'),
			path.join('C:', 'app', 'build', 'ide', 'vendor'),
		]);
	});

	it('找到存在的入口并返回根目录', () => {
		const root = tempDir();
		try {
			const entry = writeEntry(root);
			expect(resolveIdeNativesEntry({ envRoot: root, cwd: tempDir() })).toEqual({ root, entry });
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it('入口缺失时返回 null', () => {
		expect(resolveIdeNativesEntry({ envRoot: '', cwd: tempDir(), resourcesPath: '' })).toBeNull();
	});
});

describe('ideNativesVcs 加载与探测', () => {
	afterEach(() => {
		resetIdeNativesForTests();
	});

	it('原生模块不可用时给出修复命令提示', async () => {
		setIdeNativesModuleForTests(null);
		await expect(loadIdeNatives()).rejects.toThrow(/bundle-ide-tool\.mjs/);
	});

	it('能力缺失时硬失败并指名缺失项', async () => {
		const partial = { operationKind: async () => null } as unknown as PiVcsRepo;
		setIdeNativesModuleForTests({ vcsGitDiscover: () => partial });
		await expect(openPiVcsRepo(process.cwd())).rejects.toThrow(/能力缺失（commitReconciled）/);
	});

	it('完整能力面通过探测', () => {
		expect(() => assertRepoCapabilities(repoStub())).not.toThrow();
	});

	itDynamicImport('通过环境根目录动态导入根入口', async () => {
		const root = tempDir();
		writeEntry(root);
		const previousRoot = process.env.YUNA_IDE_NATIVES_ROOT;
		const previousDir = process.env.YUNA_IDE_NATIVES_DIR;
		process.env.YUNA_IDE_NATIVES_ROOT = root;
		process.env.YUNA_IDE_NATIVES_DIR = tempDir();
		resetIdeNativesForTests();
		try {
			const module = await loadIdeNatives();
			expect(typeof module.vcsGitDiscover).toBe('function');
		} finally {
			if (previousRoot === undefined) delete process.env.YUNA_IDE_NATIVES_ROOT;
			else process.env.YUNA_IDE_NATIVES_ROOT = previousRoot;
			if (previousDir === undefined) delete process.env.YUNA_IDE_NATIVES_DIR;
			else process.env.YUNA_IDE_NATIVES_DIR = previousDir;
			resetIdeNativesForTests();
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it('YUNA_IDE_NATIVES_DIR 未设置时固定到 userData 下的 native-runtime', () => {
		const previous = process.env.YUNA_IDE_NATIVES_DIR;
		delete process.env.YUNA_IDE_NATIVES_DIR;
		const userData = tempDir();
		try {
			const dir = prepareIdeNativesDir(userData);
			expect(dir).toBe(path.join(userData, 'native-runtime', 'ide-natives'));
			expect(fs.existsSync(dir)).toBe(true);
			expect(process.env.YUNA_IDE_NATIVES_DIR).toBe(dir);
		} finally {
			if (previous === undefined) delete process.env.YUNA_IDE_NATIVES_DIR;
			else process.env.YUNA_IDE_NATIVES_DIR = previous;
			fs.rmSync(userData, { recursive: true, force: true });
		}
	});
});

describe('ideNativesVcs 增量读取能力', () => {
	afterEach(() => {
		resetIdeNativesForTests();
	});

	it('读取能力缺失时硬失败并指名缺失项', () => {
		expect(() => assertVcsReadCapabilities(repoStub())).toThrow(/能力缺失（logCommits）/);
		expect(() => assertVcsReadCapabilities(readRepoStub())).not.toThrow();
	});

	it('差异能力缺失时硬失败并指名缺失项', () => {
		expect(() => assertVcsDiffCapabilities(repoStub())).toThrow(/能力缺失（diffText）/);
		expect(() => assertVcsDiffCapabilities(diffRepoStub())).not.toThrow();
	});

	it('openPiVcsRepo 透传 vcsGitDiscover 选项', async () => {
		const seen: Array<{ dir: string; options?: PiVcsGitDiscoverOptions }> = [];
		setIdeNativesModuleForTests({
			vcsGitDiscover: (dir, options) => {
				seen.push({ dir, options });
				return readRepoStub();
			},
		});
		const opened = await openPiVcsRepo('/repo', { gitDirs: true });
		expect(opened).not.toBeNull();
		expect(seen).toEqual([{ dir: '/repo', options: { gitDirs: true } }]);
	});

	it('读取方法透传入参并返回原生结果', async () => {
		const calls: unknown[] = [];
		const repo = readRepoStub({
			logCommits: async (options) => {
				calls.push(options);
				return [{ sha: 'a'.repeat(40), shortSha: 'aaaaaaa', authorName: 'Ada', date: '2026-01-01', subject: '首条' }];
			},
		});
		setIdeNativesModuleForTests({ vcsGitDiscover: () => repo });
		const opened = await openPiVcsRepo('/repo');
		const log = await opened?.logCommits?.({ rev: 'HEAD', limit: 5 });
		expect(log?.[0]?.subject).toBe('首条');
		expect(calls[0]).toEqual({ rev: 'HEAD', limit: 5 });
	});

	it('读取方法原生错误经适配层映射', async () => {
		setIdeNativesModuleForTests({
			vcsGitDiscover: () =>
				readRepoStub({
					treeEntryInfo: async () => {
						throw { name: 'VcsError', code: 'RefNotFound', message: 'rev missing' };
					},
				}),
		});
		const opened = await openPiVcsRepo('/repo');
		await expect(opened?.treeEntryInfo?.('bad', 'x')).rejects.toMatchObject({ code: 'RefNotFound' });
	});
});

describe('ideNativesVcs 错误映射', () => {
	it('保留原生 code/stdout/stderr', () => {
		const mapped = mapNativeError({
			name: 'VcsError',
			code: 'PatchFailed',
			message: 'patch failed',
			stdout: 'out',
			stderr: 'err',
		});
		expect(mapped.code).toBe('PatchFailed');
		expect(mapped.message).toBe('patch failed');
		expect(mapped.stdout).toBe('out');
		expect(mapped.stderr).toBe('err');
	});

	it('index.lock 冲突映射为可读中文提示', () => {
		const mapped = mapNativeError({
			name: 'VcsError',
			code: 'Io',
			message: 'Unable to create index.lock: File exists',
		});
		expect(mapped.code).toBe('IndexLocked');
		expect(mapped.message).toContain('共享索引被占用');
	});
});
