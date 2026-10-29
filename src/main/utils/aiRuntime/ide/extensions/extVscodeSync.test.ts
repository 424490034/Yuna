/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { extensionVersionDirUnder, registryFileUnder } from './extInstallPaths';
import { readRegistry, registryEntryOf, upsertEntry, writeRegistry } from './extRegistry';
import {
	HOST_VSCODE_ENGINE_VERSION,
	defaultVscodeExtensionsDir,
	isEngineCompatible,
	isLanguageExtension,
	scanVscodeExtensions,
	syncExtensionsFromVscode,
} from './extVscodeSync';

/** 在 VS Code 扩展根下造一个扩展目录（返回该目录绝对路径） */
async function writeVscodeExtension(
	root: string,
	directoryName: string,
	manifest: Record<string, unknown>
): Promise<string> {
	const dir = path.join(root, directoryName);
	await fsp.mkdir(dir, { recursive: true });
	await fsp.writeFile(path.join(dir, 'package.json'), JSON.stringify(manifest), 'utf-8');
	return dir;
}

/** 合法扩展清单（可覆写字段；默认归入语言类分类，避免被语言类过滤拦截） */
function manifestOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		publisher: 'demo',
		name: 'ext',
		version: '1.2.3',
		engines: { vscode: '^1.60.0' },
		categories: ['Programming Languages'],
		...overrides,
	};
}

/** 路径是否存在 */
async function exists(target: string): Promise<boolean> {
	try {
		await fsp.access(target);
		return true;
	} catch {
		return false;
	}
}

let workDir = '';
let homeDir = '';
let userDataDir = '';
let vscodeDir = '';

beforeEach(async () => {
	workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-vscode-sync-'));
	homeDir = path.join(workDir, 'home');
	userDataDir = path.join(workDir, 'userData');
	vscodeDir = defaultVscodeExtensionsDir(homeDir);
	await fsp.mkdir(vscodeDir, { recursive: true });
	await fsp.mkdir(userDataDir, { recursive: true });
});

afterEach(async () => {
	await fsp.rm(workDir, { recursive: true, force: true });
});

describe('defaultVscodeExtensionsDir', () => {
	it('取 home 下的 .vscode/extensions', () => {
		expect(defaultVscodeExtensionsDir('/home/demo')).toBe(path.join('/home/demo', '.vscode', 'extensions'));
	});
});

describe('isEngineCompatible', () => {
	const target = '1.138.0';

	it('未声明引擎要求时视为兼容', () => {
		expect(isEngineCompatible(null, target)).toBe(true);
		expect(isEngineCompatible(undefined, target)).toBe(true);
	});

	it('支持 * 通配', () => {
		expect(isEngineCompatible('*', target)).toBe(true);
	});

	it('caret 范围覆盖宿主版本', () => {
		expect(isEngineCompatible('^1.80.0', target)).toBe(true);
		expect(isEngineCompatible('^2.0.0', target)).toBe(false);
	});

	it('比较运算符范围按宿主版本判定', () => {
		expect(isEngineCompatible('>=1.60.0', target)).toBe(true);
		expect(isEngineCompatible('>1.138.0', target)).toBe(false);
		expect(isEngineCompatible('1.138.0', target)).toBe(true);
	});

	it('无法解析的引擎范围不阻断同步（保守放行，由宿主运行时决定）', () => {
		expect(isEngineCompatible('not-a-range', target)).toBe(true);
	});
});

describe('scanVscodeExtensions', () => {
	it('目录不存在时抛错（如实告知未找到 VS Code 扩展目录）', async () => {
		await expect(scanVscodeExtensions(path.join(workDir, 'missing'), '1.138.0')).rejects.toThrow(/未找到/);
	});

	it('识别可导入扩展并解析 id / 版本 / 引擎要求', async () => {
		await writeVscodeExtension(vscodeDir, 'demo.ext-1.2.3', manifestOf());
		const items = await scanVscodeExtensions(vscodeDir, '1.138.0');
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			directoryName: 'demo.ext-1.2.3',
			id: 'demo.ext',
			version: '1.2.3',
			engine: '^1.60.0',
			importable: true,
			reason: null,
		});
	});

	it('忽略 .obsolete 标记的目录', async () => {
		await writeVscodeExtension(vscodeDir, 'demo.ext-1.2.3', manifestOf());
		await fsp.writeFile(path.join(vscodeDir, '.obsolete'), JSON.stringify(['demo.ext-1.2.3']), 'utf-8');
		const items = await scanVscodeExtensions(vscodeDir, '1.138.0');
		expect(items).toEqual([]);
	});

	it('忽略非目录条目（extensions.json 等缓存文件）', async () => {
		await fsp.writeFile(path.join(vscodeDir, 'extensions.json'), '[]', 'utf-8');
		await writeVscodeExtension(vscodeDir, 'demo.ext-1.2.3', manifestOf());
		const items = await scanVscodeExtensions(vscodeDir, '1.138.0');
		expect(items.map((item) => item.directoryName)).toEqual(['demo.ext-1.2.3']);
	});

	it('缺少 package.json 的目录标记为 not-extension-dir', async () => {
		await fsp.mkdir(path.join(vscodeDir, 'random-dir'), { recursive: true });
		const items = await scanVscodeExtensions(vscodeDir, '1.138.0');
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ directoryName: 'random-dir', id: null, importable: false, reason: 'not-extension-dir' });
	});

	it('清单缺字段或 JSON 非法时标记为 invalid-manifest', async () => {
		await writeVscodeExtension(vscodeDir, 'broken.a-1.0.0', { name: 'a' });
		await writeVscodeExtension(vscodeDir, 'demo.ext-1.2.3', manifestOf({ publisher: '..' }));
		const items = await scanVscodeExtensions(vscodeDir, '1.138.0');
		expect(items).toHaveLength(2);
		expect(items.map((item) => item.reason)).toEqual(['invalid-manifest', 'invalid-manifest']);
	});

	it('引擎要求高于宿主版本时标记为 engine-incompatible', async () => {
		await writeVscodeExtension(vscodeDir, 'demo.ext-1.2.3', manifestOf({ engines: { vscode: '^1.200.0' } }));
		const items = await scanVscodeExtensions(vscodeDir, '1.138.0');
		expect(items[0]).toMatchObject({ id: 'demo.ext', importable: false, reason: 'engine-incompatible' });
	});

	it('主题等非语言类分类标记为 not-language-extension', async () => {
		await writeVscodeExtension(vscodeDir, 'demo.theme-1.0.0', manifestOf({ name: 'theme', categories: ['Themes'] }));
		await writeVscodeExtension(vscodeDir, 'demo.keymap-1.0.0', manifestOf({ name: 'keymap', categories: ['Keymaps'] }));
		const items = await scanVscodeExtensions(vscodeDir, '1.138.0');
		expect(items.map((item) => item.reason)).toEqual(['not-language-extension', 'not-language-extension']);
	});

	it('语言类分类（Linters / Programming Languages）可导入', async () => {
		await writeVscodeExtension(vscodeDir, 'dbaeumer.eslint-3.0.0', manifestOf({ name: 'eslint', categories: ['Linters'] }));
		await writeVscodeExtension(vscodeDir, 'ms-vscode.java-1.0.0', manifestOf({ name: 'java', categories: ['Programming Languages'] }));
		const items = await scanVscodeExtensions(vscodeDir, '1.138.0');
		expect(items.every((item) => item.importable)).toBe(true);
	});

	it('未声明分类但声明 languages 贡献点时按语言类放行', async () => {
		await writeVscodeExtension(
			vscodeDir,
			'demo.lang-1.0.0',
			manifestOf({ name: 'lang', categories: undefined, contributes: { languages: [{ id: 'demo-lang' }] } })
		);
		const items = await scanVscodeExtensions(vscodeDir, '1.138.0');
		expect(items[0]).toMatchObject({ id: 'demo.lang', importable: true, reason: null });
	});

	it('未声明分类且无语言贡献点时标记为 not-language-extension', async () => {
		await writeVscodeExtension(vscodeDir, 'demo.misc-1.0.0', manifestOf({ name: 'misc', categories: undefined }));
		const items = await scanVscodeExtensions(vscodeDir, '1.138.0');
		expect(items[0]).toMatchObject({ id: 'demo.misc', importable: false, reason: 'not-language-extension' });
	});

	it('非语言类扩展在同步时计入 skipped 且不落盘', async () => {
		await writeVscodeExtension(vscodeDir, 'demo.theme-1.0.0', manifestOf({ name: 'theme', categories: ['Themes'] }));
		const result = await syncExtensionsFromVscode({ sourceDir: vscodeDir, userDataDir });
		expect(result.imported).toEqual([]);
		expect(result.skipped[0]).toMatchObject({ id: 'demo.theme', reason: 'not-language-extension' });
		expect(await exists(extensionVersionDirUnder(userDataDir, 'demo.theme', '1.0.0'))).toBe(false);
	});

	it('目录本身即扩展目录时视作单条候选（用户误选到具体扩展目录）', async () => {
		const single = await writeVscodeExtension(workDir, 'demo.ext-1.2.3', manifestOf());
		const items = await scanVscodeExtensions(single, '1.138.0');
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ id: 'demo.ext', importable: true });
	});
});

describe('isLanguageExtension', () => {
	it('命中语言类官方分类时为真', () => {
		expect(isLanguageExtension({ categories: ['Programming Languages'] })).toBe(true);
		expect(isLanguageExtension({ categories: ['Linters'] })).toBe(true);
		expect(isLanguageExtension({ categories: ['Formatters'] })).toBe(true);
		expect(isLanguageExtension({ categories: ['Snippets'] })).toBe(true);
		expect(isLanguageExtension({ categories: ['Debuggers'] })).toBe(true);
		expect(isLanguageExtension({ categories: ['Testing'] })).toBe(true);
	});

	it('功能性分类（主题/组件类）为假', () => {
		expect(isLanguageExtension({ categories: ['Themes'] })).toBe(false);
		expect(isLanguageExtension({ categories: ['Keymaps'] })).toBe(false);
		expect(isLanguageExtension({ categories: ['Extension Packs'] })).toBe(false);
		expect(isLanguageExtension({ categories: ['Other'] })).toBe(false);
	});

	it('大小写与空白不敏感', () => {
		expect(isLanguageExtension({ categories: [' programming languages ']})).toBe(true);
	});

	it('无分类但声明语言贡献点时为真', () => {
		expect(isLanguageExtension({ contributes: { languages: [{ id: 'x' }] } })).toBe(true);
		expect(isLanguageExtension({ contributes: { grammars: [{ language: 'x' }] } })).toBe(true);
	});

	it('无分类且贡献点为空数组时为假', () => {
		expect(isLanguageExtension({ contributes: { languages: [], grammars: [] } })).toBe(false);
	});

	it('非对象入参为假', () => {
		expect(isLanguageExtension(null)).toBe(false);
		expect(isLanguageExtension('x')).toBe(false);
	});
});

describe('syncExtensionsFromVscode', () => {
	it('复制扩展目录到托管根并登记 source 为 vscode-sync', async () => {
		await writeVscodeExtension(vscodeDir, 'demo.ext-1.2.3', manifestOf());
		await fsp.writeFile(path.join(vscodeDir, 'demo.ext-1.2.3', 'extension.js'), 'exports.activate=()=>{};', 'utf-8');

		const result = await syncExtensionsFromVscode({ sourceDir: vscodeDir, userDataDir });

		expect(result.scanned).toBe(1);
		expect(result.imported).toEqual([{ id: 'demo.ext', version: '1.2.3', dir: extensionVersionDirUnder(userDataDir, 'demo.ext', '1.2.3') }]);
		expect(result.skipped).toEqual([]);
		expect(result.failed).toEqual([]);
		expect(result.supportedEngine).toBe(HOST_VSCODE_ENGINE_VERSION);

		const target = extensionVersionDirUnder(userDataDir, 'demo.ext', '1.2.3');
		await expect(fsp.access(path.join(target, 'extension.js'))).resolves.toBeUndefined();
		const state = await readRegistry(registryFileUnder(userDataDir));
		expect(registryEntryOf(state, 'demo.ext')).toMatchObject({
			id: 'demo.ext',
			version: '1.2.3',
			source: 'vscode-sync',
			enabled: true,
			status: 'installed',
			installPath: target,
		});
	});

	it('已装同 id 时跳过且不覆盖既有安装目录', async () => {
		await writeVscodeExtension(vscodeDir, 'demo.ext-1.2.3', manifestOf());
		const existingVersionDir = extensionVersionDirUnder(userDataDir, 'demo.ext', '0.9.0');
		await fsp.mkdir(existingVersionDir, { recursive: true });
		await fsp.writeFile(path.join(existingVersionDir, 'sentinel.txt'), 'keep', 'utf-8');
		await writeRegistry(registryFileUnder(userDataDir), {
			version: 1,
			extensions: {
				'demo.ext': {
					id: 'demo.ext',
					version: '0.9.0',
					source: 'open-vsx',
					enabled: true,
					status: 'installed',
					installPath: existingVersionDir,
					installedAt: 1,
				},
			},
		});

		const result = await syncExtensionsFromVscode({ sourceDir: vscodeDir, userDataDir });

		expect(result.imported).toEqual([]);
		expect(result.skipped).toHaveLength(1);
		expect(result.skipped[0]).toMatchObject({ directoryName: 'demo.ext-1.2.3', id: 'demo.ext', reason: 'already-installed' });
		await expect(fsp.access(path.join(existingVersionDir, 'sentinel.txt'))).resolves.toBeUndefined();
		expect(await exists(extensionVersionDirUnder(userDataDir, 'demo.ext', '1.2.3'))).toBe(false);
	});

	it('引擎不兼容的候选计入 skipped 且不落盘', async () => {
		await writeVscodeExtension(vscodeDir, 'demo.ext-1.2.3', manifestOf({ engines: { vscode: '^1.200.0' } }));
		const result = await syncExtensionsFromVscode({ sourceDir: vscodeDir, userDataDir });
		expect(result.imported).toEqual([]);
		expect(result.skipped[0]).toMatchObject({ id: 'demo.ext', reason: 'engine-incompatible' });
		expect(await exists(extensionVersionDirUnder(userDataDir, 'demo.ext', '1.2.3'))).toBe(false);
	});

	it('同一批里后出现的同 id 候选择跳过（只导入第一份）', async () => {
		await writeVscodeExtension(vscodeDir, 'demo.ext-1.2.3', manifestOf());
		await writeVscodeExtension(vscodeDir, 'demo.ext-1.3.0', manifestOf({ version: '1.3.0' }));
		const result = await syncExtensionsFromVscode({ sourceDir: vscodeDir, userDataDir });
		expect(result.imported.map((item) => item.version)).toEqual(['1.2.3']);
		expect(result.skipped[0]).toMatchObject({ id: 'demo.ext', reason: 'already-installed' });
	});

	it('落位失败时计入 failed 且不留半成品目录', async () => {
		await writeVscodeExtension(vscodeDir, 'demo.ext-1.2.3', manifestOf());
		// info 在托管根下用同名文件占位：mkdir(extensions/demo.ext) 必然失败，模拟落位失败
		const blocking = path.join(userDataDir, 'extensions', 'demo.ext');
		await fsp.mkdir(path.dirname(blocking), { recursive: true });
		await fsp.writeFile(blocking, 'occupied', 'utf-8');

		const result = await syncExtensionsFromVscode({ sourceDir: vscodeDir, userDataDir });

		expect(result.imported).toEqual([]);
		expect(result.failed).toHaveLength(1);
		expect(result.failed[0]).toMatchObject({ directoryName: 'demo.ext-1.2.3', id: 'demo.ext' });
		expect(await exists(extensionVersionDirUnder(userDataDir, 'demo.ext', '1.2.3'))).toBe(false);
		expect(await exists(registryFileUnder(userDataDir))).toBe(false);
	});

	it('清理半成品时不影响注册表内其他已装扩展', async () => {
		await writeVscodeExtension(vscodeDir, 'demo.ext-1.2.3', manifestOf());
		const otherVersionDir = extensionVersionDirUnder(userDataDir, 'other.ext', '2.0.0');
		await fsp.mkdir(otherVersionDir, { recursive: true });
		const base = { enabled: true, status: 'installed' as const, installedAt: 1 };
		await writeRegistry(
			registryFileUnder(userDataDir),
			upsertEntry({ version: 1, extensions: {} }, { id: 'other.ext', version: '2.0.0', source: 'open-vsx', installPath: otherVersionDir, ...base })
		);

		const result = await syncExtensionsFromVscode({ sourceDir: vscodeDir, userDataDir });

		expect(result.imported).toHaveLength(1);
		const state = await readRegistry(registryFileUnder(userDataDir));
		expect(Object.keys(state.extensions).sort()).toEqual(['demo.ext', 'other.ext']);
	});

	it('目录不存在时抛错，由调用方转为失败态提示', async () => {
		await expect(syncExtensionsFromVscode({ sourceDir: path.join(workDir, 'missing'), userDataDir })).rejects.toThrow(/未找到/);
	});

	it('逐条上报进度：done 从 1 递增到 total，id 为候选标识', async () => {
		await writeVscodeExtension(vscodeDir, 'demo.ext-1.2.3', manifestOf());
		await writeVscodeExtension(vscodeDir, 'demo.ext2-2.0.0', manifestOf({ name: 'ext2', version: '2.0.0' }));
		await fsp.mkdir(path.join(vscodeDir, 'random-dir'), { recursive: true });
		const seen: Array<{ done: number; total: number; id: string }> = [];

		await syncExtensionsFromVscode({ sourceDir: vscodeDir, userDataDir, onProgress: (progress) => seen.push(progress) });

		expect(seen.map((item) => item.done)).toEqual([1, 2, 3]);
		expect(seen.every((item) => item.total === 3)).toBe(true);
		// info 非扩展目录用目录名兜底，保证每一条候选都有可展示标识
		expect(seen.map((item) => item.id)).toEqual(['demo.ext', 'demo.ext2', 'random-dir']);
	});

	it('未传 onProgress 时不报错（进度为可选能力）', async () => {
		await writeVscodeExtension(vscodeDir, 'demo.ext-1.2.3', manifestOf());
		await expect(syncExtensionsFromVscode({ sourceDir: vscodeDir, userDataDir })).resolves.toMatchObject({ scanned: 1 });
	});
});
