/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { bootstrapLanguageSupportAt } from './languageSupportBootstrap';
import { readInstallState } from './lspInstallState';
import { serverInstallDirUnder, stateFileUnder } from './lspInstallPaths';
import { createEmptyStateFile } from './lspServerTypes';
import type { LspInstallStateFile } from './lspServerTypes';
import { writeInstallState } from './lspInstallState';

/** 写入状态 */
async function seed(userDataDir: string, state: LspInstallStateFile): Promise<void> {
	await writeInstallState(stateFileUnder(userDataDir), state);
}

describe('bootstrapLanguageSupportAt', () => {
	let workDir = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lsp-boot-'));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('总开关关闭时不做任何事（零开销）', async () => {
		const state = createEmptyStateFile();
		state.servers.python = { id: 'python', version: '1.40.2', status: 'installed', enabled: true };
		await seed(workDir, state);
		await bootstrapLanguageSupportAt(workDir);
		const persisted = await readInstallState(stateFileUnder(workDir));
		expect(persisted.servers.python).toMatchObject({ status: 'installed', enabled: true });
	});

	it('开启且安装目录存在时保持 installed', async () => {
		const installDir = serverInstallDirUnder(workDir, 'python', '1.40.2');
		await fsp.mkdir(installDir, { recursive: true });
		const state = createEmptyStateFile();
		state.enabled = true;
		state.servers.python = { id: 'python', version: '1.40.2', status: 'installed', enabled: true };
		await seed(workDir, state);
		await bootstrapLanguageSupportAt(workDir);
		const persisted = await readInstallState(stateFileUnder(workDir));
		expect(persisted.servers.python).toMatchObject({ status: 'installed', enabled: true });
	});

	it('开启但安装目录已被清理时标记 failed 并停用', async () => {
		const state = createEmptyStateFile();
		state.enabled = true;
		state.servers.python = { id: 'python', version: '1.40.2', status: 'installed', enabled: true };
		await seed(workDir, state);
		await bootstrapLanguageSupportAt(workDir);
		const persisted = await readInstallState(stateFileUnder(workDir));
		expect(persisted.servers.python).toMatchObject({ status: 'failed', enabled: false });
		expect(persisted.servers.python?.error).toContain('安装目录缺失');
	});

	it('重复调用幂等（状态稳定）', async () => {
		const state = createEmptyStateFile();
		state.enabled = true;
		state.servers.python = { id: 'python', version: '1.40.2', status: 'installed', enabled: true };
		await seed(workDir, state);
		await bootstrapLanguageSupportAt(workDir);
		await bootstrapLanguageSupportAt(workDir);
		const persisted = await readInstallState(stateFileUnder(workDir));
		expect(persisted.servers.python?.status).toBe('failed');
	});
});
