/**
 * 原生适配层测试：根目录优先级、入口解析、缓存目录、能力探测与原生错误映射。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
	assertRepoCapabilities,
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
