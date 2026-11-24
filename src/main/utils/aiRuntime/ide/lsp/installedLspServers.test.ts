/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
	collectInstalledLspServers,
	DOWNLOADED_SERVER_PREFIX,
	mergeDownloadedLspConfigs,
} from './installedLspServers';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { jreInstallDirUnder, serverInstallDirUnder, stateFileUnder } from './lspInstallPaths';
import { createEmptyStateFile } from './lspServerTypes';
import type { LspInstallStateFile } from './lspServerTypes';
import { writeInstallState } from './lspInstallState';

/** 写入状态文件 */
async function seedState(userDataDir: string, state: LspInstallStateFile): Promise<void> {
	await writeInstallState(stateFileUnder(userDataDir), state);
}

describe('collectInstalledLspServers', () => {
	let workDir = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lsp-installed-'));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('总开关关闭时不汇入任何配置', async () => {
		const state = createEmptyStateFile();
		state.servers.python = { id: 'python', version: '1.40.2', status: 'installed', enabled: true };
		await seedState(workDir, state);
		await expect(collectInstalledLspServers(workDir)).resolves.toEqual({});
	});

	it('已安装且启用时汇入配置（含 Electron 内置 Node 运行标记）', async () => {
		const state = createEmptyStateFile();
		state.enabled = true;
		state.servers.python = { id: 'python', version: '1.40.2', status: 'installed', enabled: true };
		await seedState(workDir, state);
		const merged = await collectInstalledLspServers(workDir);
		const config = merged[`${DOWNLOADED_SERVER_PREFIX}python`];
		expect(config).toBeDefined();
		expect(config!.scope).toBe('downloaded');
		expect(config!.extensionToLanguage['.py']).toBe('python');
		expect(config!.env).toEqual({ ELECTRON_RUN_AS_NODE: '1' });
	});

	it('已安装但未启用时不汇入', async () => {
		const state = createEmptyStateFile();
		state.enabled = true;
		state.servers.python = { id: 'python', version: '1.40.2', status: 'installed', enabled: false };
		await seedState(workDir, state);
		await expect(collectInstalledLspServers(workDir)).resolves.toEqual({});
	});

	it('已安装 TypeScript 时汇入下载型配置', async () => {
		const state = createEmptyStateFile();
		state.enabled = true;
		state.servers.typescript = { id: 'typescript', version: '5.1.3', status: 'installed', enabled: true };
		await seedState(workDir, state);
		const merged = await collectInstalledLspServers(workDir);
		const config = merged[`${DOWNLOADED_SERVER_PREFIX}typescript`];
		expect(config).toBeDefined();
		expect(config!.scope).toBe('downloaded');
		expect(config!.extensionToLanguage['.ts']).toBe('typescript');
		expect(config!.env).toEqual({ ELECTRON_RUN_AS_NODE: '1' });
	});

	it('Java 缺托管 JRE 时跳过该条目不抛错', async () => {
		const state = createEmptyStateFile();
		state.enabled = true;
		state.servers.java = { id: 'java', version: '1.61.0', status: 'installed', enabled: true };
		await seedState(workDir, state);
		await expect(collectInstalledLspServers(workDir, 'win32', 'x64')).resolves.toEqual({});
	});

	/** 落位 Java 安装目录、托管 JRE 与 launcher jar */
	async function seedJavaInstall(launcherName: string): Promise<string> {
		const installDir = serverInstallDirUnder(workDir, 'java', '1.61.0');
		const plugins = path.join(installDir, 'plugins');
		await fsp.mkdir(plugins, { recursive: true });
		await fsp.writeFile(path.join(plugins, launcherName), '', 'utf-8');
		const jreDir = jreInstallDirUnder(workDir, 'win32-x64', '21');
		await fsp.mkdir(path.join(jreDir, 'bin'), { recursive: true });
		await fsp.writeFile(path.join(jreDir, 'bin', 'java.exe'), '', 'utf-8');
		return plugins;
	}

	it('重复收集命中指纹缓存，不重复扫描启动器目录', async () => {
		const plugins = await seedJavaInstall('org.eclipse.equinox.launcher_1.6.700.jar');
		const state = createEmptyStateFile();
		state.enabled = true;
		state.servers.java = { id: 'java', version: '1.61.0', status: 'installed', enabled: true };
		await seedState(workDir, state);
		const spy = jest.spyOn(fsp, 'readdir');
		try {
			const first = await collectInstalledLspServers(workDir, 'win32', 'x64');
			const second = await collectInstalledLspServers(workDir, 'win32', 'x64');
			expect(first[`${DOWNLOADED_SERVER_PREFIX}java`]?.args).toContain(
				path.join(plugins, 'org.eclipse.equinox.launcher_1.6.700.jar')
			);
			expect(second).toBe(first);
			// info 两次收集只触发一次启动器目录扫描
			expect(spy).toHaveBeenCalledTimes(1);
		} finally {
			spy.mockRestore();
		}
	});

	it('启动器目录变化后缓存失效并重新定位', async () => {
		const plugins = await seedJavaInstall('org.eclipse.equinox.launcher_1.6.700.jar');
		const state = createEmptyStateFile();
		state.enabled = true;
		state.servers.java = { id: 'java', version: '1.61.0', status: 'installed', enabled: true };
		await seedState(workDir, state);
		const key = `${DOWNLOADED_SERVER_PREFIX}java`;
		const first = await collectInstalledLspServers(workDir, 'win32', 'x64');
		expect(first[key]?.args).toContain(path.join(plugins, 'org.eclipse.equinox.launcher_1.6.700.jar'));
		await new Promise((resolve) => setTimeout(resolve, 5));
		await fsp.writeFile(path.join(plugins, 'org.eclipse.equinox.launcher_1.6.900.jar'), '', 'utf-8');
		const second = await collectInstalledLspServers(workDir, 'win32', 'x64');
		expect(second[key]?.args).toContain(path.join(plugins, 'org.eclipse.equinox.launcher_1.6.900.jar'));
	});

	it('安装目录被清理后缓存失效并跳过该条目', async () => {
		await seedJavaInstall('org.eclipse.equinox.launcher_1.6.700.jar');
		const state = createEmptyStateFile();
		state.enabled = true;
		state.servers.java = { id: 'java', version: '1.61.0', status: 'installed', enabled: true };
		await seedState(workDir, state);
		const key = `${DOWNLOADED_SERVER_PREFIX}java`;
		await expect(collectInstalledLspServers(workDir, 'win32', 'x64')).resolves.toHaveProperty(key);
		await fsp.rm(serverInstallDirUnder(workDir, 'java', '1.61.0'), { recursive: true, force: true });
		const after = await collectInstalledLspServers(workDir, 'win32', 'x64');
		expect(after[key]).toBeUndefined();
	});
});

describe('mergeDownloadedLspConfigs', () => {
	const baseTs: ScopedLspServerConfig = {
		command: 'node',
		args: ['cli.mjs', '--stdio'],
		extensionToLanguage: { '.ts': 'typescript' },
		scope: 'builtin',
		source: 'yuna-builtin',
	};

	it('下载型 TypeScript 覆盖内置 TypeScript 通道，避免双服务器', () => {
		const merged = mergeDownloadedLspConfigs(
			{
				'plugin:yuna-builtin:typescript': baseTs,
				'plugin:yuna-builtin:typescript-native': { ...baseTs, command: 'tsc' },
			},
			{
				[`${DOWNLOADED_SERVER_PREFIX}typescript`]: {
					...baseTs,
					scope: 'downloaded',
					source: 'downloaded',
				},
			},
		);
		expect(merged['plugin:yuna-builtin:typescript']).toBeUndefined();
		expect(merged['plugin:yuna-builtin:typescript-native']).toBeUndefined();
		expect(merged[`${DOWNLOADED_SERVER_PREFIX}typescript`]).toBeDefined();
	});

	it('无下载型 TypeScript 时保留内置配置', () => {
		const merged = mergeDownloadedLspConfigs(
			{ 'plugin:yuna-builtin:typescript': baseTs },
			{},
		);
		expect(merged['plugin:yuna-builtin:typescript']).toBe(baseTs);
	});
});
