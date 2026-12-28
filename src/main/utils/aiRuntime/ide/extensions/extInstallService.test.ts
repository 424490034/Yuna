/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { extensionDirUnder, extensionVersionDirUnder, extensionsRootUnder, registryFileUnder } from './extInstallPaths';
import {
	buildActivationIndex,
	listConfigurationContributions,
	listDeclaredCommands,
	checksumUrlFor,
	createDefaultExtInstallDeps,
	installFromMarket,
	installFromVsix,
	listExtensionFiles,
	listInstalledExtensions,
	markExtensionCrashed,
	readExtensionFile,
	readExtensionFileRaw,
	readExtensionManifestIdentity,
	restartExtension,
	setExtensionEnabled,
	statExtensionPath,
	uninstallExtension,
} from './extInstallService';
import type { ExtInstallDeps } from './extInstallService';
import { readRegistry, registryEntryOf } from './extRegistry';

/** 构造 .vsix（zip）缓冲区；入参为「归档内路径 → 文本内容」 */
async function buildVsix(files: Record<string, string>): Promise<Buffer> {
	const zip = new JSZip();
	for (const [entryPath, content] of Object.entries(files)) {
		zip.file(entryPath, content);
	}
	return zip.generateAsync({ type: 'nodebuffer' });
}

/** 合法扩展归档内容（可覆写单条） */
function validVsixFiles(overrides: Record<string, string> = {}): Record<string, string> {
	return {
		'extension/package.json': JSON.stringify({
			name: 'demo-ext',
			publisher: 'demo',
			version: '1.2.3',
			main: './out/extension.js',
			engines: { vscode: '*' },
		}),
		'extension/out/extension.js': 'exports.activate = () => {};',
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

describe('checksumUrlFor', () => {
	it('把 .vsix 地址换成同名 .sha256', () => {
		expect(checksumUrlFor('https://open-vsx.org/api/p/x/1.0.0/file/p.x-1.0.0.vsix')).toBe(
			'https://open-vsx.org/api/p/x/1.0.0/file/p.x-1.0.0.sha256'
		);
	});

	it('非 .vsix 地址原样返回（校验值解析不到时由调用方跳过）', () => {
		expect(checksumUrlFor('https://open-vsx.org/api/p/x')).toBe('https://open-vsx.org/api/p/x');
	});
});

describe('readExtensionManifestIdentity', () => {
	let workDir = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-manifest-'));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('解析出 id / 版本 / 入口', async () => {
		await fsp.writeFile(
			path.join(workDir, 'package.json'),
			JSON.stringify({ publisher: 'demo', name: 'demo-ext', version: '1.2.3', main: './out/extension.js' }),
			'utf-8'
		);
		await expect(readExtensionManifestIdentity(workDir)).resolves.toEqual({
			id: 'demo.demo-ext',
			publisher: 'demo',
			name: 'demo-ext',
			version: '1.2.3',
			main: './out/extension.js',
		});
	});

	it('未声明 main 时返回 null', async () => {
		await fsp.writeFile(
			path.join(workDir, 'package.json'),
			JSON.stringify({ publisher: 'demo', name: 'demo-ext', version: '1.0.0' }),
			'utf-8'
		);
		await expect(readExtensionManifestIdentity(workDir)).resolves.toMatchObject({ main: null });
	});

	it('缺少 publisher/name/version 时抛错', async () => {
		await fsp.writeFile(path.join(workDir, 'package.json'), JSON.stringify({ name: 'x' }), 'utf-8');
		await expect(readExtensionManifestIdentity(workDir)).rejects.toThrow(/缺少 publisher\/name\/version/);
	});

	it('入口越界时抛错', async () => {
		await fsp.writeFile(
			path.join(workDir, 'package.json'),
			JSON.stringify({ publisher: 'demo', name: 'demo-ext', version: '1.0.0', main: '../outside.js' }),
			'utf-8'
		);
		await expect(readExtensionManifestIdentity(workDir)).rejects.toThrow(/扩展入口越界/);
	});

	it('清单不是合法 JSON 时抛错', async () => {
		await fsp.writeFile(path.join(workDir, 'package.json'), '{ not json', 'utf-8');
		await expect(readExtensionManifestIdentity(workDir)).rejects.toThrow(/不是合法 JSON/);
	});
});

describe('installFromVsix', () => {
	let workDir = '';
	let vsixPath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-install-'));
		vsixPath = path.join(workDir, 'demo.demo-ext-1.2.3.vsix');
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('解包后把 extension/ 内容落位到版本目录并返回身份', async () => {
		await fsp.writeFile(vsixPath, await buildVsix(validVsixFiles()));
		const installed = await installFromVsix(vsixPath, { userDataDir: workDir });

		expect(installed.id).toBe('demo.demo-ext');
		expect(installed.version).toBe('1.2.3');
		expect(installed.dir).toBe(extensionVersionDirUnder(workDir, 'demo.demo-ext', '1.2.3'));
		await expect(exists(path.join(installed.dir, 'package.json'))).resolves.toBe(true);
		await expect(exists(path.join(installed.dir, 'out', 'extension.js'))).resolves.toBe(true);
	});

	it('顶层缺少 extension/package.json 时拒绝且不产生版本目录', async () => {
		await fsp.writeFile(vsixPath, await buildVsix({ 'package.json': '{"name":"x"}' }));
		await expect(installFromVsix(vsixPath, { userDataDir: workDir })).rejects.toThrow(
			/顶层缺少 extension\/package\.json/
		);
		await expect(exists(extensionsRootUnder(workDir))).resolves.toBe(true);
		expect(await fsp.readdir(extensionsRootUnder(workDir))).toEqual([]);
	});

	it('归档含 ../ 穿越条目时拒绝，且不在扩展根下留下任何目录', async () => {
		await fsp.writeFile(vsixPath, await buildVsix({ '../evil.txt': 'pwned', ...validVsixFiles() }));
		await expect(installFromVsix(vsixPath, { userDataDir: workDir })).rejects.toThrow(
			/relative path|归档条目路径非法/
		);
		await expect(exists(path.join(workDir, 'evil.txt'))).resolves.toBe(false);
		expect(await fsp.readdir(extensionsRootUnder(workDir))).toEqual([]);
	});

	it('清单非法时拒绝且不产生版本目录', async () => {
		await fsp.writeFile(vsixPath, await buildVsix(validVsixFiles({ 'extension/package.json': '{"name":"x"}' })));
		await expect(installFromVsix(vsixPath, { userDataDir: workDir })).rejects.toThrow(
			/缺少 publisher\/name\/version/
		);
		expect(await fsp.readdir(extensionsRootUnder(workDir))).toEqual([]);
	});

	it('文件不存在时拒绝', async () => {
		await expect(
			installFromVsix(path.join(workDir, 'missing.vsix'), { userDataDir: workDir })
		).rejects.toThrow(/VSIX 文件不存在/);
	});

	it('重复安装同版本时覆盖旧目录', async () => {
		await fsp.writeFile(vsixPath, await buildVsix(validVsixFiles()));
		const first = await installFromVsix(vsixPath, { userDataDir: workDir });
		await fsp.writeFile(path.join(first.dir, 'stale.txt'), 'stale', 'utf-8');

		await fsp.writeFile(vsixPath, await buildVsix(validVsixFiles({ 'extension/extra.txt': 'new' })));
		const second = await installFromVsix(vsixPath, { userDataDir: workDir });

		expect(second.dir).toBe(first.dir);
		await expect(exists(path.join(second.dir, 'stale.txt'))).resolves.toBe(false);
		await expect(exists(path.join(second.dir, 'extra.txt'))).resolves.toBe(true);
	});
});

describe('installFromMarket', () => {
	let workDir = '';
	let vsixBuffer: Buffer = Buffer.alloc(0);
	let downloadDest = '';
	let downloadUrl = '';

	/** 构造把预置归档写入目标路径的下载替身 */
	function createDeps(overrides: Partial<ExtInstallDeps> = {}): ExtInstallDeps {
		return {
			...createDefaultExtInstallDeps(),
			async download(url, destPath) {
				downloadUrl = url;
				downloadDest = destPath;
				await fsp.mkdir(path.dirname(destPath), { recursive: true });
				await fsp.writeFile(destPath, vsixBuffer);
			},
			async fetchChecksum() {
				return null;
			},
			...overrides,
		};
	}

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-market-install-'));
		vsixBuffer = await buildVsix(validVsixFiles());
		downloadDest = '';
		downloadUrl = '';
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('先下载到 .part 再原子改名，安装成功后落位版本目录', async () => {
		const installed = await installFromMarket('demo.demo-ext', '1.2.3', {
			userDataDir: workDir,
			deps: createDeps(),
		});

		// info 下载目标必须是 .part（若未改名，解包读不到 extension.vsix，安装不会成功）
		expect(downloadDest.endsWith('.vsix.part')).toBe(true);
		expect(installed.dir).toBe(extensionVersionDirUnder(workDir, 'demo.demo-ext', '1.2.3'));
		await expect(exists(path.join(installed.dir, 'package.json'))).resolves.toBe(true);
	});

	it('使用配置的市场源拼接下载地址', async () => {
		await installFromMarket('demo.demo-ext', '1.2.3', {
			userDataDir: workDir,
			marketplaceUrl: 'https://mirror.example.com',
			deps: createDeps(),
		});
		expect(downloadUrl).toBe(
			'https://mirror.example.com/api/demo/demo-ext/1.2.3/file/demo.demo-ext-1.2.3.vsix'
		);
	});

	it('校验值不匹配时安装失败且不留版本目录', async () => {
		const deps = createDeps({ async fetchChecksum() {
			return 'f'.repeat(64);
		} });
		await expect(
			installFromMarket('demo.demo-ext', '1.2.3', { userDataDir: workDir, deps })
		).rejects.toThrow(/完整性校验失败/);
		expect(await fsp.readdir(extensionsRootUnder(workDir))).toEqual([]);
	});

	it('校验源不可达（返回 null）时不阻断安装', async () => {
		const installed = await installFromMarket('demo.demo-ext', '1.2.3', {
			userDataDir: workDir,
			deps: createDeps(),
		});
		await expect(exists(path.join(installed.dir, 'package.json'))).resolves.toBe(true);
	});

	it('下载失败时抛错且清理临时目录', async () => {
		const deps = createDeps({
			async download() {
				throw new Error('network down');
			},
		});
		await expect(
			installFromMarket('demo.demo-ext', '1.2.3', { userDataDir: workDir, deps })
		).rejects.toThrow('network down');
		expect(await fsp.readdir(extensionsRootUnder(workDir))).toEqual([]);
	});
});

describe('安装登记注册表', () => {
	let workDir = '';
	let vsixPath = '';

	/** 生成指定版本的合法归档内容 */
	function vsixOfVersion(version: string): Record<string, string> {
		return validVsixFiles({
			'extension/package.json': JSON.stringify({
				name: 'demo-ext',
				publisher: 'demo',
				version,
				main: './out/extension.js',
			}),
		});
	}

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-registry-install-'));
		vsixPath = path.join(workDir, 'demo.demo-ext.vsix');
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('本地 .vsix 安装后登记 source=vsix 且 installPath 指向版本目录', async () => {
		await fsp.writeFile(vsixPath, await buildVsix(vsixOfVersion('1.2.3')));
		await installFromVsix(vsixPath, { userDataDir: workDir });

		const state = await readRegistry(registryFileUnder(workDir));
		expect(registryEntryOf(state, 'demo.demo-ext')).toEqual({
			id: 'demo.demo-ext',
			version: '1.2.3',
			source: 'vsix',
			enabled: true,
			status: 'installed',
			installPath: extensionVersionDirUnder(workDir, 'demo.demo-ext', '1.2.3'),
			installedAt: expect.any(Number),
		});
	});

	it('市场安装后登记 source=open-vsx', async () => {
		const buffer = await buildVsix(vsixOfVersion('1.2.3'));
		const deps: ExtInstallDeps = {
			...createDefaultExtInstallDeps(),
			async download(_url, destPath) {
				await fsp.mkdir(path.dirname(destPath), { recursive: true });
				await fsp.writeFile(destPath, buffer);
			},
			async fetchChecksum() {
				return null;
			},
		};
		await installFromMarket('demo.demo-ext', '1.2.3', { userDataDir: workDir, deps });

		const state = await readRegistry(registryFileUnder(workDir));
		expect(registryEntryOf(state, 'demo.demo-ext')).toMatchObject({
			version: '1.2.3',
			source: 'open-vsx',
			status: 'installed',
			enabled: true,
		});
	});

	it('升级到新版本时清理旧版本目录并更新注册表版本', async () => {
		await fsp.writeFile(vsixPath, await buildVsix(vsixOfVersion('1.2.3')));
		await installFromVsix(vsixPath, { userDataDir: workDir });

		await fsp.writeFile(vsixPath, await buildVsix(vsixOfVersion('2.0.0')));
		const upgraded = await installFromVsix(vsixPath, { userDataDir: workDir });

		expect(upgraded.version).toBe('2.0.0');
		expect(await fsp.readdir(extensionDirUnder(workDir, 'demo.demo-ext'))).toEqual(['2.0.0']);
		const state = await readRegistry(registryFileUnder(workDir));
		expect(registryEntryOf(state, 'demo.demo-ext')).toMatchObject({ version: '2.0.0' });
	});
});

describe('uninstallExtension', () => {
	let workDir = '';
	let vsixPath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-uninstall-'));
		vsixPath = path.join(workDir, 'demo.demo-ext.vsix');
		await fsp.writeFile(vsixPath, await buildVsix(validVsixFiles()));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('删除扩展目录并移除注册表项', async () => {
		const installed = await installFromVsix(vsixPath, { userDataDir: workDir });
		await expect(exists(installed.dir)).resolves.toBe(true);

		await uninstallExtension('demo.demo-ext', { userDataDir: workDir });

		await expect(exists(extensionDirUnder(workDir, 'demo.demo-ext'))).resolves.toBe(false);
		const state = await readRegistry(registryFileUnder(workDir));
		expect(registryEntryOf(state, 'demo.demo-ext')).toBeUndefined();
	});

	it('未安装的 id 卸载不抛错（幂等）', async () => {
		await expect(uninstallExtension('demo.not-installed', { userDataDir: workDir })).resolves.toBeUndefined();
	});

	it('越界 id（../ 或指向根）被拒绝，且哨兵目录与注册表项均完好', async () => {
		await installFromVsix(vsixPath, { userDataDir: workDir });
		const sentinel = path.join(workDir, 'precious');
		await fsp.mkdir(sentinel, { recursive: true });
		await fsp.writeFile(path.join(sentinel, 'keep.txt'), 'x', 'utf-8');

		// info 越界形态：上跳一层、指向根自身、绝对路径，均须拒绝（不得删除托管目录之外的内容）
		await expect(uninstallExtension('../precious', { userDataDir: workDir })).rejects.toThrow(/非法的扩展标识/);
		await expect(uninstallExtension('..', { userDataDir: workDir })).rejects.toThrow(/非法的扩展标识/);
		await expect(uninstallExtension('.', { userDataDir: workDir })).rejects.toThrow(/非法的扩展标识/);
		await expect(uninstallExtension(path.join(workDir, 'precious'), { userDataDir: workDir })).rejects.toThrow(
			/非法的扩展标识/
		);

		await expect(exists(path.join(sentinel, 'keep.txt'))).resolves.toBe(true);
		const state = await readRegistry(registryFileUnder(workDir));
		expect(registryEntryOf(state, 'demo.demo-ext')).toBeDefined();
	});
});

describe('setExtensionEnabled', () => {
	let workDir = '';
	let vsixPath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-toggle-'));
		vsixPath = path.join(workDir, 'demo.demo-ext.vsix');
		await fsp.writeFile(vsixPath, await buildVsix(validVsixFiles()));
		await installFromVsix(vsixPath, { userDataDir: workDir });
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('禁用仅改元数据（状态置 disabled），版本目录保留', async () => {
		const entry = await setExtensionEnabled('demo.demo-ext', false, { userDataDir: workDir });

		expect(entry).toMatchObject({ enabled: false, status: 'disabled', version: '1.2.3' });
		await expect(exists(extensionVersionDirUnder(workDir, 'demo.demo-ext', '1.2.3'))).resolves.toBe(true);
		const state = await readRegistry(registryFileUnder(workDir));
		expect(registryEntryOf(state, 'demo.demo-ext')).toMatchObject({ enabled: false, status: 'disabled' });
	});

	it('重新启用恢复状态为 installed', async () => {
		await setExtensionEnabled('demo.demo-ext', false, { userDataDir: workDir });
		const entry = await setExtensionEnabled('demo.demo-ext', true, { userDataDir: workDir });
		expect(entry).toMatchObject({ enabled: true, status: 'installed' });
	});

	it('未安装的 id 拒绝启停', async () => {
		await expect(setExtensionEnabled('demo.not-installed', false, { userDataDir: workDir })).rejects.toThrow(
			/扩展未安装/
		);
	});
});

describe('listInstalledExtensions', () => {
	let workDir = '';
	let vsixPath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-list-'));
		vsixPath = path.join(workDir, 'demo.vsix');
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('无注册表时返回空数组', async () => {
		await expect(listInstalledExtensions({ userDataDir: workDir })).resolves.toEqual([]);
	});

	it('返回已安装条目（按 id 升序）', async () => {
		await fsp.writeFile(
			vsixPath,
			await buildVsix(
				validVsixFiles({
					'extension/package.json': JSON.stringify({
						name: 'z-ext',
						publisher: 'zeta',
						version: '1.0.0',
						main: './out/extension.js',
					}),
				})
			)
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });

		await fsp.writeFile(
			vsixPath,
			await buildVsix(
				validVsixFiles({
					'extension/package.json': JSON.stringify({
						name: 'a-ext',
						publisher: 'alpha',
						version: '1.0.0',
						main: './out/extension.js',
					}),
				})
			)
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });

		const entries = await listInstalledExtensions({ userDataDir: workDir });
		expect(entries.map((entry) => entry.id)).toEqual(['alpha.a-ext', 'zeta.z-ext']);
	});

	it('默认不读清单：入口点标记缺省不出现', async () => {
		await fsp.writeFile(
			vsixPath,
			await buildVsix(
				validVsixFiles({
					'extension/package.json': JSON.stringify({
						name: 'z-ext',
						publisher: 'zeta',
						version: '1.0.0',
						main: './out/extension.js',
					}),
				})
			)
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });

		const entries = await listInstalledExtensions({ userDataDir: workDir });
		expect(entries[0]).not.toHaveProperty('hasMainEntry');
		expect(entries[0]).not.toHaveProperty('hasBrowserEntry');
	});

	it('withEntryPoints 打开时读清单补出入口点标记（浏览器扩展与桌面扩展可区分）', async () => {
		await fsp.writeFile(
			vsixPath,
			await buildVsix(
				validVsixFiles({
					'extension/package.json': JSON.stringify({
						name: 'web-only',
						publisher: 'zeta',
						version: '1.0.0',
						browser: './dist/web.js',
					}),
				})
			)
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });

		await fsp.writeFile(
			vsixPath,
			await buildVsix(
				validVsixFiles({
					'extension/package.json': JSON.stringify({
						name: 'desk-ext',
						publisher: 'alpha',
						version: '1.0.0',
						main: './out/extension.js',
					}),
				})
			)
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });

		const entries = await listInstalledExtensions({ userDataDir: workDir, withEntryPoints: true });

		expect(entries.map((entry) => [entry.id, entry.hasMainEntry, entry.hasBrowserEntry])).toEqual([
			['alpha.desk-ext', true, false],
			['zeta.web-only', false, true],
		]);
	});

	it('清单缺失时该条不补入口点标记，其余条目照常返回', async () => {
		await fsp.writeFile(
			vsixPath,
			await buildVsix(
				validVsixFiles({
					'extension/package.json': JSON.stringify({
						name: 'desk-ext',
						publisher: 'alpha',
						version: '1.0.0',
						main: './out/extension.js',
					}),
				})
			)
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });
		// info 抹掉清单模拟「清单缺失 / 损坏」：入口点标记只能缺省，读盘失败不得中断整份列表
		const [entry] = await listInstalledExtensions({ userDataDir: workDir });
		await fsp.rm(path.join(entry!.installPath, 'package.json'));

		const entries = await listInstalledExtensions({ userDataDir: workDir, withEntryPoints: true });

		expect(entries.map((item) => item.id)).toEqual(['alpha.desk-ext']);
		expect(entries[0]).not.toHaveProperty('hasMainEntry');
	});
});

describe('listExtensionFiles', () => {
	let workDir = '';
	let vsixPath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-files-'));
		vsixPath = path.join(workDir, 'demo.demo-ext.vsix');
		await fsp.writeFile(vsixPath, await buildVsix(validVsixFiles()));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('返回扩展目录内全部文件的相对 POSIX 路径（含嵌套子目录，按字典序）', async () => {
		await installFromVsix(vsixPath, { userDataDir: workDir });
		const files = await listExtensionFiles('demo.demo-ext', { userDataDir: workDir });
		expect(files).toEqual(['out/extension.js', 'package.json']);
	});

	it('未安装的 id 拒绝', async () => {
		await expect(listExtensionFiles('demo.not-installed', { userDataDir: workDir })).rejects.toThrow(/扩展未安装/);
	});

	it('注册表 installPath 越界时拒绝（防越界读取）', async () => {
		await installFromVsix(vsixPath, { userDataDir: workDir });
		const filePath = registryFileUnder(workDir);
		const state = await readRegistry(filePath);
		const entry = state.extensions['demo.demo-ext']!;
		// info 模拟注册表被外部篡改：installPath 指向托管根之外
		await fsp.writeFile(
			filePath,
			JSON.stringify({
				version: 1,
				extensions: { 'demo.demo-ext': { ...entry, installPath: path.dirname(workDir) } },
			}),
			'utf-8'
		);
		await expect(listExtensionFiles('demo.demo-ext', { userDataDir: workDir })).rejects.toThrow(/越界/);
	});
});

describe('内置扩展（随应用分发）', () => {
	let workDir = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-builtin-'));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('卸载被拒绝：产物随应用分发，不可删除', async () => {
		await expect(
			uninstallExtension('vscode.typescript-language-features', { userDataDir: workDir })
		).rejects.toThrow(/内置扩展不可卸载/);
	});
});

describe('statExtensionPath', () => {
	let workDir = '';
	let vsixPath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-path-info-'));
		vsixPath = path.join(workDir, 'demo.demo-ext.vsix');
		await fsp.writeFile(vsixPath, await buildVsix(validVsixFiles()));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('文件返回大小且标记为非目录', async () => {
		await installFromVsix(vsixPath, { userDataDir: workDir });
		const info = await statExtensionPath('demo.demo-ext', 'package.json', { userDataDir: workDir });
		expect(info.exists).toBe(true);
		expect(info.isDirectory).toBe(false);
		expect(info.size).toBeGreaterThan(0);
	});

	it('扩展根目录返回子项（供宿主 readdir 按需解析）', async () => {
		await installFromVsix(vsixPath, { userDataDir: workDir });
		const info = await statExtensionPath('demo.demo-ext', '', { userDataDir: workDir });
		expect(info.exists).toBe(true);
		expect(info.isDirectory).toBe(true);
		expect(info.children.map((child) => child.name)).toContain('package.json');
	});

	it('缺失的路径返回 exists:false（不抛错，宿主按 FileNotFound 处理）', async () => {
		await installFromVsix(vsixPath, { userDataDir: workDir });
		const info = await statExtensionPath('demo.demo-ext', 'missing/nope.js', { userDataDir: workDir });
		expect(info.exists).toBe(false);
	});

	it('未安装的 id 拒绝', async () => {
		await expect(
			statExtensionPath('demo.not-installed', 'package.json', { userDataDir: workDir })
		).rejects.toThrow(/扩展未安装/);
	});

	it('路径越界时拒绝', async () => {
		await installFromVsix(vsixPath, { userDataDir: workDir });
		await expect(
			statExtensionPath('demo.demo-ext', '../../escape.js', { userDataDir: workDir })
		).rejects.toThrow(/越界/);
	});
});

describe('readExtensionFile', () => {
	let workDir = '';
	let vsixPath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-read-file-'));
		vsixPath = path.join(workDir, 'demo.demo-ext.vsix');
		await fsp.writeFile(vsixPath, await buildVsix(validVsixFiles()));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('读取文本文件返回 utf8 原文', async () => {
		await installFromVsix(vsixPath, { userDataDir: workDir });
		await expect(readExtensionFile('demo.demo-ext', 'package.json', { userDataDir: workDir })).resolves.toEqual({
			content: expect.stringContaining('demo-ext'),
			encoding: 'utf8',
		});
	});

	it('二进制文件返回 base64（内容含 NUL 字节）', async () => {
		await fsp.writeFile(
			vsixPath,
			await buildVsix(validVsixFiles({ 'extension/out/icon.bin': '\u0000\u0001binary' }))
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });
		await expect(readExtensionFile('demo.demo-ext', 'out/icon.bin', { userDataDir: workDir })).resolves.toEqual({
			content: Buffer.from('\u0000\u0001binary', 'utf-8').toString('base64'),
			encoding: 'base64',
		});
	});

	it('未安装的 id 拒绝', async () => {
		await expect(
			readExtensionFile('demo.not-installed', 'package.json', { userDataDir: workDir })
		).rejects.toThrow(/扩展未安装/);
	});

	it('越界相对路径被拒绝（不得读取扩展目录之外）', async () => {
		await installFromVsix(vsixPath, { userDataDir: workDir });
		await expect(
			readExtensionFile('demo.demo-ext', '../../../../etc/passwd', { userDataDir: workDir })
		).rejects.toThrow(/越界/);
		await expect(
			readExtensionFile('demo.demo-ext', path.resolve(workDir, 'secret.txt'), { userDataDir: workDir })
		).rejects.toThrow(/越界/);
	});
});

describe('readExtensionFileRaw（宿主按需 fetch 的原始字节）', () => {
	let workDir = '';
	let vsixPath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-read-raw-'));
		vsixPath = path.join(workDir, 'demo.demo-ext.vsix');
		await fsp.writeFile(vsixPath, await buildVsix(validVsixFiles()));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('脚本按 JS MIME 返回原文（宿主据此按模块加载）', async () => {
		await installFromVsix(vsixPath, { userDataDir: workDir });
		const file = await readExtensionFileRaw('demo.demo-ext', 'out/extension.js', { userDataDir: workDir });
		expect(file.mimeType).toBe('text/javascript');
		expect(file.buffer.toString('utf-8')).toBe('exports.activate = () => {};');
	});

	it('清单按 JSON MIME 返回', async () => {
		await installFromVsix(vsixPath, { userDataDir: workDir });
		const file = await readExtensionFileRaw('demo.demo-ext', 'package.json', { userDataDir: workDir });
		expect(file.mimeType).toBe('application/json');
		expect(file.buffer.toString('utf-8')).toContain('demo-ext');
	});

	it('二进制文件原样返回字节（不做 base64 包装）', async () => {
		await fsp.writeFile(
			vsixPath,
			await buildVsix(validVsixFiles({ 'extension/out/icon.bin': '\u0000\u0001binary' }))
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });
		const file = await readExtensionFileRaw('demo.demo-ext', 'out/icon.bin', { userDataDir: workDir });
		expect([...file.buffer]).toEqual([0, 1, ...Buffer.from('binary', 'utf-8')]);
	});

	it('未安装的 id 拒绝', async () => {
		await expect(
			readExtensionFileRaw('demo.not-installed', 'package.json', { userDataDir: workDir })
		).rejects.toThrow(/扩展未安装/);
	});

	it('越界相对路径被拒绝（不得读取扩展目录之外）', async () => {
		await installFromVsix(vsixPath, { userDataDir: workDir });
		await expect(
			readExtensionFileRaw('demo.demo-ext', '../../../../etc/passwd', { userDataDir: workDir })
		).rejects.toThrow(/越界/);
	});
});

describe('buildActivationIndex', () => {
	let workDir = '';
	let vsixPath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-activation-'));
		vsixPath = path.join(workDir, 'demo.vsix');
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	/** 以指定清单安装一个扩展（清单覆写后写入 vsix） */
	async function installWithManifest(manifest: Record<string, unknown>): Promise<void> {
		await fsp.writeFile(
			vsixPath,
			await buildVsix(
				validVsixFiles({ 'extension/package.json': JSON.stringify(manifest) })
			)
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });
	}

	it('未安装任何扩展时返回空索引', async () => {
		await expect(buildActivationIndex({ userDataDir: workDir })).resolves.toEqual({
			startup: [],
			byLanguage: {},
			byCommand: {},
			byEvent: {},
		});
	});

	it('按声明把 onLanguage / onCommand / * 分别建索引', async () => {
		await installWithManifest({
			name: 'demo-ext',
			publisher: 'demo',
			version: '1.2.3',
			main: './out/extension.js',
			activationEvents: ['onLanguage:python', 'onCommand:demo.hello', '*'],
		});

		const index = await buildActivationIndex({ userDataDir: workDir });
		expect(index).toEqual({
			startup: ['demo.demo-ext'],
			byLanguage: { python: ['demo.demo-ext'] },
			byCommand: { 'demo.hello': ['demo.demo-ext'] },
			byEvent: {
				'onLanguage:python': ['demo.demo-ext'],
				'onCommand:demo.hello': ['demo.demo-ext'],
				'*': ['demo.demo-ext'],
			},
		});
	});

	it('禁用扩展不进索引，重新启用后回到索引', async () => {
		await installWithManifest({
			name: 'demo-ext',
			publisher: 'demo',
			version: '1.2.3',
			main: './out/extension.js',
			activationEvents: ['onLanguage:python'],
		});

		await setExtensionEnabled('demo.demo-ext', false, { userDataDir: workDir });
		await expect(buildActivationIndex({ userDataDir: workDir })).resolves.toEqual({
			startup: [],
			byLanguage: {},
			byCommand: {},
			byEvent: {},
		});

		await setExtensionEnabled('demo.demo-ext', true, { userDataDir: workDir });
		expect((await buildActivationIndex({ userDataDir: workDir })).byLanguage.python).toEqual(['demo.demo-ext']);
	});

	it('未写 activationEvents 但声明 languages 时按 onLanguage 兜底', async () => {
		await installWithManifest({
			name: 'demo-ext',
			publisher: 'demo',
			version: '1.2.3',
			main: './out/extension.js',
			contributes: { languages: [{ id: 'toml', extensions: ['.toml'] }] },
		});

		expect((await buildActivationIndex({ userDataDir: workDir })).byLanguage.toml).toEqual(['demo.demo-ext']);
	});

	it('单个扩展清单损坏时跳过该扩展，其余扩展仍进索引', async () => {
		await installWithManifest({
			name: 'good-ext',
			publisher: 'demo',
			version: '1.0.0',
			main: './out/extension.js',
			activationEvents: ['onLanguage:python'],
		});
		await installWithManifest({
			name: 'bad-ext',
			publisher: 'demo',
			version: '1.0.0',
			main: './out/extension.js',
			activationEvents: ['onLanguage:rust'],
		});
		// info 安装完成后破坏第二个扩展的清单，模拟磁盘损坏
		await fsp.writeFile(
			path.join(extensionVersionDirUnder(workDir, 'demo.bad-ext', '1.0.0'), 'package.json'),
			'{ not json'
		);

		const index = await buildActivationIndex({ userDataDir: workDir });
		expect(index.byLanguage).toEqual({ python: ['demo.good-ext'] });
	});
});

describe('崩溃熔断状态流转', () => {
	let workDir = '';
	let vsixPath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-crash-'));
		vsixPath = path.join(workDir, 'demo.vsix');
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	/** 安装一个声明 python 语言激活的扩展 */
	async function installDemo(): Promise<void> {
		await fsp.writeFile(
			vsixPath,
			await buildVsix(
				validVsixFiles({
					'extension/package.json': JSON.stringify({
						name: 'demo-ext',
						publisher: 'demo',
						version: '1.2.3',
						main: './out/extension.js',
						activationEvents: ['onLanguage:python'],
					}),
				})
			)
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });
	}

	it('熔断停用置 crashed 且不再启用，扩展退出激活索引但保留安装目录', async () => {
		await installDemo();

		const entry = await markExtensionCrashed('demo.demo-ext', { userDataDir: workDir });

		expect(entry).toMatchObject({ enabled: false, status: 'crashed' });
		// info 崩溃停用与手动禁用同口径：不参与激活索引
		await expect(buildActivationIndex({ userDataDir: workDir })).resolves.toEqual({
			startup: [],
			byLanguage: {},
			byCommand: {},
			byEvent: {},
		});
		// info 崩溃不是卸载：版本目录必须保留，用户可重启恢复
		await expect(exists(extensionVersionDirUnder(workDir, 'demo.demo-ext', '1.2.3'))).resolves.toBe(true);
	});

	it('重启清崩溃态并重新启用，扩展回到激活索引', async () => {
		await installDemo();
		await markExtensionCrashed('demo.demo-ext', { userDataDir: workDir });

		const entry = await restartExtension('demo.demo-ext', { userDataDir: workDir });

		expect(entry).toMatchObject({ enabled: true, status: 'installed' });
		expect((await buildActivationIndex({ userDataDir: workDir })).byLanguage.python).toEqual(['demo.demo-ext']);
	});

	it('未安装扩展的熔断停用与重启均抛错', async () => {
		await expect(markExtensionCrashed('demo.nope', { userDataDir: workDir })).rejects.toThrow('扩展未安装');
		await expect(restartExtension('demo.nope', { userDataDir: workDir })).rejects.toThrow('扩展未安装');
	});
});

describe('已启用扩展的清单声明读取', () => {
	let workDir = '';
	let vsixPath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-declared-'));
		vsixPath = path.join(workDir, 'demo.vsix');
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	/** 以指定清单安装一个扩展 */
	async function installWithManifest(manifest: Record<string, unknown>): Promise<void> {
		await fsp.writeFile(
			vsixPath,
			await buildVsix(validVsixFiles({ 'extension/package.json': JSON.stringify(manifest) }))
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });
	}

	it('未安装任何扩展时命令与配置声明均为空', async () => {
		await expect(listDeclaredCommands({ userDataDir: workDir })).resolves.toEqual([]);
		await expect(listConfigurationContributions({ userDataDir: workDir })).resolves.toEqual([]);
	});

	it('命令声明带归属扩展 id，且同一命令 id 只保留首次声明', async () => {
		await installWithManifest({
			name: 'demo-ext',
			publisher: 'demo',
			version: '1.0.0',
			main: './out/extension.js',
			contributes: {
				commands: [
					{ command: 'demo.hello', title: 'Hello' },
					{ command: 'demo.hello', title: '重复声明' },
					{ command: 'demo.world', title: 'World' },
				],
			},
		});

		await expect(listDeclaredCommands({ userDataDir: workDir })).resolves.toEqual([
			{ id: 'demo.hello', title: 'Hello', extensionId: 'demo.demo-ext' },
			{ id: 'demo.world', title: 'World', extensionId: 'demo.demo-ext' },
		]);
	});

	it('禁用扩展的命令与配置声明不进结果，重新启用后回到结果', async () => {
		await installWithManifest({
			name: 'demo-ext',
			publisher: 'demo',
			version: '1.0.0',
			main: './out/extension.js',
			contributes: {
				commands: [{ command: 'demo.hello', title: 'Hello' }],
				configuration: { title: 'Demo', properties: { 'demo.enabled': { type: 'boolean' } } },
			},
		});

		await setExtensionEnabled('demo.demo-ext', false, { userDataDir: workDir });
		await expect(listDeclaredCommands({ userDataDir: workDir })).resolves.toEqual([]);
		await expect(listConfigurationContributions({ userDataDir: workDir })).resolves.toEqual([]);

		await setExtensionEnabled('demo.demo-ext', true, { userDataDir: workDir });
		expect(await listDeclaredCommands({ userDataDir: workDir })).toHaveLength(1);
	});

	it('配置声明取 title 与 properties，缺 title 回落扩展 id', async () => {
		await installWithManifest({
			name: 'demo-ext',
			publisher: 'demo',
			version: '1.0.0',
			main: './out/extension.js',
			contributes: {
				configuration: { properties: { 'demo.enabled': { type: 'boolean', default: true } } },
			},
		});

		await expect(listConfigurationContributions({ userDataDir: workDir })).resolves.toEqual([
			{
				extensionId: 'demo.demo-ext',
				title: 'demo.demo-ext',
				properties: { 'demo.enabled': { type: 'boolean', default: true } },
				displayName: null,
				icon: null,
				version: '1.0.0',
			},
		]);
	});

	it('配置声明携带扩展展示信息与 logo（displayName/icon/version）', async () => {
		await installWithManifest({
			name: 'demo-ext',
			publisher: 'demo',
			version: '1.0.0',
			displayName: 'Demo 扩展',
			icon: 'media/icon.png',
			main: './out/extension.js',
			contributes: {
				configuration: { title: 'Demo', properties: { 'demo.enabled': { type: 'boolean' } } },
			},
		});

		const items = await listConfigurationContributions({ userDataDir: workDir });
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			extensionId: 'demo.demo-ext',
			title: 'Demo',
			displayName: 'Demo 扩展',
			icon: 'media/icon.png',
			version: '1.0.0',
		});
	});

	it('icon 越界（指向扩展目录之外）时不携带该字段，displayName 缺省为 null', async () => {
		await installWithManifest({
			name: 'demo-ext',
			publisher: 'demo',
			version: '1.0.0',
			main: './out/extension.js',
			contributes: {
				configuration: { title: 'Demo', properties: { 'demo.enabled': { type: 'boolean' } } },
			},
		});
		// info 单独装一个 icon 越界的扩展验证沙箱拦截
		await fsp.writeFile(
			vsixPath,
			await buildVsix(
				validVsixFiles({
					'extension/package.json': JSON.stringify({
						name: 'evil-icon',
						publisher: 'demo',
						version: '1.0.0',
						icon: '../escape.png',
						main: './out/extension.js',
						contributes: { configuration: { title: 'X', properties: { 'x.k': { type: 'string' } } } },
					}),
				})
			)
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });

		const items = await listConfigurationContributions({ userDataDir: workDir });
		const evil = items.find((item) => item.extensionId === 'demo.evil-icon');
		expect(evil).toBeDefined();
		expect(evil?.icon).toBeNull();
		expect(evil?.displayName).toBeNull();
		// info 正常扩展不受影响
		const good = items.find((item) => item.extensionId === 'demo.demo-ext');
		expect(good).toBeDefined();
	});

	it('配置 title/description 的 %NLS% 占位符按扩展目录 package.nls.json 解析', async () => {
		await fsp.writeFile(
			vsixPath,
			await buildVsix(
				validVsixFiles({
					'extension/package.json': JSON.stringify({
						name: 'nls-ext',
						publisher: 'demo',
						version: '1.0.0',
						main: './out/extension.js',
						contributes: {
							configuration: {
								title: '%ext.title%',
								properties: {
									'demo.mode': {
										type: 'string',
										default: 'medium',
										description: '%ext.mode.desc%',
									},
								},
							},
						},
					}),
					'extension/package.nls.json': JSON.stringify({
						'ext.title': '演示配置',
						'ext.mode.desc': '触发模式说明',
					}),
				})
			)
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });

		const items = await listConfigurationContributions({ userDataDir: workDir });
		expect(items).toHaveLength(1);
		expect(items[0].title).toBe('演示配置');
		const schema = items[0].properties['demo.mode'] as Record<string, unknown>;
		expect(schema.description).toBe('触发模式说明');
	});

	it('NLS 键缺失时保留原占位符，不阻断其余字段', async () => {
		await fsp.writeFile(
			vsixPath,
			await buildVsix(
				validVsixFiles({
					'extension/package.json': JSON.stringify({
						name: 'nls-ext',
						publisher: 'demo',
						version: '1.0.0',
						main: './out/extension.js',
						contributes: {
							configuration: {
								title: '%ext.missing%',
								properties: { 'demo.k': { type: 'string', markdownDescription: '%ext.ok%' } },
							},
						},
					}),
					'extension/package.nls.json': JSON.stringify({ 'ext.ok': '存在的键' }),
				})
			)
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });

		const items = await listConfigurationContributions({ userDataDir: workDir });
		expect(items[0].title).toBe('%ext.missing%');
		const schema = items[0].properties['demo.k'] as Record<string, unknown>;
		expect(schema.markdownDescription).toBe('存在的键');
	});

	it('displayName 的 %NLS% 占位符同样按 nls 表解析', async () => {
		await fsp.writeFile(
			vsixPath,
			await buildVsix(
				validVsixFiles({
					'extension/package.json': JSON.stringify({
						name: 'nls-ext',
						publisher: 'demo',
						version: '1.0.0',
						displayName: '%displayName%',
						main: './out/extension.js',
						contributes: {
							configuration: { title: 'X', properties: { 'demo.k': { type: 'string' } } },
						},
					}),
					'extension/package.nls.json': JSON.stringify({ displayName: '演示扩展' }),
				})
			)
		);
		await installFromVsix(vsixPath, { userDataDir: workDir });

		const items = await listConfigurationContributions({ userDataDir: workDir });
		expect(items[0].displayName).toBe('演示扩展');
	});

	it('configuration 非对象或 properties 非对象时跳过该扩展（不产出空壳条目）', async () => {
		await installWithManifest({
			name: 'string-config',
			publisher: 'demo',
			version: '1.0.0',
			main: './out/extension.js',
			contributes: { configuration: 'nope' },
		});
		await installWithManifest({
			name: 'array-props',
			publisher: 'demo',
			version: '1.0.0',
			main: './out/extension.js',
			contributes: { configuration: { title: 'X', properties: [] } },
		});

		await expect(listConfigurationContributions({ userDataDir: workDir })).resolves.toEqual([]);
	});

	it('configuration 数组分节合并全部 properties，不丢弃后续 section', async () => {
		await installWithManifest({
			name: 'multi-section',
			publisher: 'demo',
			version: '1.0.0',
			main: './out/extension.js',
			contributes: {
				configuration: [
					{ title: 'First', properties: { 'a.one': { type: 'boolean', default: true } } },
					{ title: 'Second', properties: { 'b.two': { type: 'number', default: 2 } } },
				],
			},
		});

		const items = await listConfigurationContributions({ userDataDir: workDir });
		const item = items.find((entry) => entry.extensionId === 'demo.multi-section');
		expect(item?.title).toBe('First');
		expect(Object.keys(item?.properties ?? {})).toEqual(['a.one', 'b.two']);
	});
});
