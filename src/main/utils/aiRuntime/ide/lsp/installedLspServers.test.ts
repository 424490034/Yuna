/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { collectInstalledLspServers, DOWNLOADED_SERVER_PREFIX } from './installedLspServers';
import { stateFileUnder } from './lspInstallPaths';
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

	it('首期不汇入 TypeScript（仍由既有 TS 通道提供）', async () => {
		const state = createEmptyStateFile();
		state.enabled = true;
		state.servers.typescript = { id: 'typescript', version: '5.1.3', status: 'installed', enabled: true };
		await seedState(workDir, state);
		await expect(collectInstalledLspServers(workDir)).resolves.toEqual({});
	});

	it('Java 缺托管 JRE 时跳过该条目不抛错', async () => {
		const state = createEmptyStateFile();
		state.enabled = true;
		state.servers.java = { id: 'java', version: '1.61.0', status: 'installed', enabled: true };
		await seedState(workDir, state);
		await expect(collectInstalledLspServers(workDir, 'win32', 'x64')).resolves.toEqual({});
	});
});
