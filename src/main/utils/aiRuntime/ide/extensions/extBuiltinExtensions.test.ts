/**
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
	BUILTIN_EXTENSIONS,
	builtinEntryById,
	builtinExtensionsRootUnder,
	builtinRegistryEntries,
	isBuiltinExtensionAvailable,
	isBuiltinExtensionId,
	mergeBuiltinEntries,
} from './extBuiltinExtensions';
import type { ExtBuiltinExtensionDef } from './extBuiltinExtensions';
import type { ExtRegistryEntry } from './extRegistry';

/** 内置扩展 id（与 build-tslf.mjs 产出一致） */
const TSLF_ID = 'vscode.typescript-language-features';

/** 在给定根下写出某内置扩展的清单（模拟构建产物已就绪） */
function writeBuiltinManifest(root: string, def: ExtBuiltinExtensionDef): void {
	const dir = path.join(root, def.dirName);
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', publisher: 'vscode' }), 'utf-8');
}

/** 构造一条普通（非内置）注册表条目 */
function userEntry(id: string, overrides: Partial<ExtRegistryEntry> = {}): ExtRegistryEntry {
	return {
		id,
		version: '1.0.0',
		source: 'open-vsx',
		enabled: true,
		status: 'installed',
		installPath: `/tmp/extensions/${id}/1.0.0`,
		installedAt: 1,
		...overrides,
	};
}

describe('builtinExtensionsRootUnder', () => {
	it('打包态（app.asar）换到解包目录：asar 内文件无法被子进程 require', () => {
		const root = builtinExtensionsRootUnder('/app/resources/app.asar');
		expect(root).toContain('app.asar.unpacked');
		expect(root).not.toContain('app.asar' + path.sep);
		expect(root.endsWith(path.join('dist-electron', 'ext-host-node', 'builtin-extensions'))).toBe(true);
	});

	it('开发态（无 asar）按原路径拼接', () => {
		const root = builtinExtensionsRootUnder('/repo');
		expect(root).toBe(path.join('/repo', 'dist-electron', 'ext-host-node', 'builtin-extensions'));
	});

	it('应用路径为空串时按根目录拼接（调用方按未分发处理）', () => {
		expect(builtinExtensionsRootUnder('')).toBe(
			path.join('dist-electron', 'ext-host-node', 'builtin-extensions')
		);
	});
});

describe('isBuiltinExtensionId', () => {
	it('内置扩展 id 判定为真', () => {
		expect(isBuiltinExtensionId(TSLF_ID)).toBe(true);
	});

	it('普通扩展 id 判定为假', () => {
		expect(isBuiltinExtensionId('demo.demo-ext')).toBe(false);
	});
});

describe('builtinRegistryEntries', () => {
	let root = '';

	beforeEach(() => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'builtin-ext-'));
	});

	afterEach(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('产物缺失时不产出条目（未分发不改变既有行为）', () => {
		expect(builtinRegistryEntries([], root)).toEqual([]);
	});

	it('产物就绪时产出条目：来源为 builtin、默认启用、安装路径落在内置根内', () => {
		const def = BUILTIN_EXTENSIONS[0]!;
		writeBuiltinManifest(root, def);
		const entries = builtinRegistryEntries([], root);
		expect(entries).toHaveLength(1);
		const entry = entries[0]!;
		expect(entry.id).toBe(def.id);
		expect(entry.version).toBe(def.version);
		expect(entry.source).toBe('builtin');
		expect(entry.enabled).toBe(true);
		expect(entry.status).toBe('installed');
		expect(entry.isBuiltin).toBe(true);
		expect(entry.installPath).toBe(path.join(root, def.dirName));
	});

	it('用户覆盖（禁用）生效：注册表同 id 条目的启用位与状态被沿用', () => {
		const def = BUILTIN_EXTENSIONS[0]!;
		writeBuiltinManifest(root, def);
		const override = userEntry(def.id, { source: 'builtin', enabled: false, status: 'disabled' });
		const entries = builtinRegistryEntries([override], root);
		expect(entries[0]!.enabled).toBe(false);
		expect(entries[0]!.status).toBe('disabled');
		// info 安装路径与版本以内置定义为准，注册表不可篡改
		expect(entries[0]!.installPath).toBe(path.join(root, def.dirName));
		expect(entries[0]!.version).toBe(def.version);
	});
});

describe('mergeBuiltinEntries', () => {
	let root = '';

	beforeEach(() => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'builtin-merge-'));
	});

	afterEach(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('内置扩展与已装扩展合并，按 id 升序', () => {
		writeBuiltinManifest(root, BUILTIN_EXTENSIONS[0]!);
		const merged = mergeBuiltinEntries([userEntry('demo.demo-ext')], root);
		expect(merged.map((entry) => entry.id)).toEqual(['demo.demo-ext', TSLF_ID]);
	});

	it('内置 id 不重复：注册表同 id 条目只作覆盖、不额外出现', () => {
		const def = BUILTIN_EXTENSIONS[0]!;
		writeBuiltinManifest(root, def);
		const merged = mergeBuiltinEntries([userEntry(def.id, { source: 'builtin' })], root);
		expect(merged.filter((entry) => entry.id === def.id)).toHaveLength(1);
	});

	it('产物缺失时退化为纯注册表条目', () => {
		const merged = mergeBuiltinEntries([userEntry('demo.demo-ext')], root);
		expect(merged.map((entry) => entry.id)).toEqual(['demo.demo-ext']);
	});

	it('根不可用（非 Electron 环境）时不引入内置扩展', () => {
		const merged = mergeBuiltinEntries([userEntry('demo.demo-ext')], null);
		expect(merged.map((entry) => entry.id)).toEqual(['demo.demo-ext']);
		expect(builtinRegistryEntries([], null)).toEqual([]);
		expect(builtinEntryById(TSLF_ID, null)).toBeNull();
	});
});

describe('builtinEntryById / isBuiltinExtensionAvailable', () => {
	let root = '';

	beforeEach(() => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'builtin-byid-'));
	});

	afterEach(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('产物缺失时取不到条目（启停 / 熔断写入路径据此判定未安装）', () => {
		expect(builtinEntryById(TSLF_ID, root)).toBeNull();
		expect(isBuiltinExtensionAvailable(BUILTIN_EXTENSIONS[0]!, root)).toBe(false);
	});

	it('产物就绪时取到条目', () => {
		const def = BUILTIN_EXTENSIONS[0]!;
		writeBuiltinManifest(root, def);
		expect(isBuiltinExtensionAvailable(def, root)).toBe(true);
		expect(builtinEntryById(TSLF_ID, root)?.id).toBe(TSLF_ID);
	});
});
