// info 原生 tsc 探测单元测试（注入文件系统与版本探针，不执行外部命令）
import path from 'node:path';
import {
	applyNativeTypescriptSelection,
	resolveWorkspaceTsc,
	typescriptPackageDir,
	typescriptSpeaksLsp,
} from './typescriptNativeProbe';
import type { ScopedLspServerConfig } from './pluginLspTypes';

/** 构造内存文件系统 */
function seamWith(files: string[]) {
	const set = new Set(files.map((item) => path.resolve(item)));
	return {
		exists: (target: string) => set.has(path.resolve(target)),
		realpath: (target: string) => path.resolve(target),
	};
}

describe('typescriptPackageDir', () => {
	it('识别 npm 包布局', () => {
		const tsc = path.resolve('/ws/node_modules/typescript/bin/tsc');
		const seam = seamWith([path.resolve('/ws/node_modules/typescript/package.json')]);
		expect(typescriptPackageDir(tsc, seam)).toBe(path.resolve('/ws/node_modules/typescript'));
	});

	it('非 npm 布局返回 null', () => {
		expect(typescriptPackageDir(path.resolve('/nix/store/bin/tsc'), seamWith([]))).toBeNull();
	});
});

describe('typescriptSpeaksLsp', () => {
	it('包内仍有 lib/tsserver.js 时为旧版实现', () => {
		const tsc = path.resolve('/ws/node_modules/typescript/bin/tsc');
		const seam = seamWith([
			path.resolve('/ws/node_modules/typescript/package.json'),
			path.resolve('/ws/node_modules/typescript/lib/tsserver.js'),
		]);
		expect(typescriptSpeaksLsp(tsc, '/ws', seam)).toBe(false);
	});

	it('包内缺少 tsserver.js 时为原生实现', () => {
		const tsc = path.resolve('/ws/node_modules/typescript/bin/tsc');
		const seam = seamWith([path.resolve('/ws/node_modules/typescript/package.json')]);
		expect(typescriptSpeaksLsp(tsc, '/ws', seam)).toBe(true);
	});

	it('非 npm 布局按版本号判断', () => {
		const tsc = path.resolve('/nix/store/bin/tsc');
		const seam = {
			...seamWith([]),
			runVersion: () => 'Version 7.0.0',
		};
		expect(typescriptSpeaksLsp(tsc, '/ws', seam)).toBe(true);
		const legacy = { ...seamWith([]), runVersion: () => 'Version 5.9.3' };
		expect(typescriptSpeaksLsp(tsc, '/ws', legacy)).toBe(false);
	});
});

describe('resolveWorkspaceTsc', () => {
	it('非 TypeScript 项目不探测', () => {
		expect(resolveWorkspaceTsc('/ws', seamWith([]))).toBeNull();
	});

	it('TypeScript 项目优先使用本地 tsc', () => {
		const root = path.resolve('/ws');
		const local = path.resolve('/ws/node_modules/typescript/bin/tsc');
		const seam = {
			exists: (target: string) =>
				[path.resolve('/ws/package.json'), local].includes(path.resolve(target)),
			resolveExecutable: () => path.resolve('/usr/bin/tsc'),
		};
		expect(resolveWorkspaceTsc(root, seam)).toBe(local);
	});
});

describe('applyNativeTypescriptSelection', () => {
	/** 内置 TS 配置 */
	function builtin(): Record<string, ScopedLspServerConfig> {
		return {
			'plugin:yuna-builtin:typescript': {
				command: 'node',
				args: ['cli.mjs', '--stdio'],
				extensionToLanguage: { '.ts': 'typescript' },
				scope: 'builtin',
				source: 'yuna-builtin',
			},
		};
	}

	it('原生 tsc 可用时替换内置 typescript-language-server', () => {
		const servers = builtin();
		const root = path.resolve('/ws');
		const tsc = path.resolve('/ws/node_modules/typescript/bin/tsc');
		const seam = {
			exists: (target: string) =>
				[
					path.resolve('/ws/package.json'),
					tsc,
					path.resolve('/ws/node_modules/typescript/package.json'),
				].includes(path.resolve(target)),
		};
		applyNativeTypescriptSelection(servers, root, seam);
		expect(servers['plugin:yuna-builtin:typescript']).toBeUndefined();
		expect(servers['plugin:yuna-builtin:typescript-native']).toMatchObject({
			command: tsc,
			args: ['--lsp', '--stdio'],
			scope: 'builtin',
		});
	});

	it('旧版 tsc 保留内置 typescript-language-server', () => {
		const servers = builtin();
		const root = path.resolve('/ws');
		const tsc = path.resolve('/ws/node_modules/typescript/bin/tsc');
		const seam = {
			exists: (target: string) =>
				[
					path.resolve('/ws/package.json'),
					tsc,
					path.resolve('/ws/node_modules/typescript/package.json'),
					path.resolve('/ws/node_modules/typescript/lib/tsserver.js'),
				].includes(path.resolve(target)),
		};
		applyNativeTypescriptSelection(servers, root, seam);
		expect(servers['plugin:yuna-builtin:typescript']).toBeDefined();
		expect(servers['plugin:yuna-builtin:typescript-native']).toBeUndefined();
	});
});
