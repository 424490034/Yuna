/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { LspInstallDeps } from './lspInstallDeps';
import { jreInstallDirUnder, serverInstallDirUnder, stateFileUnder } from './lspInstallPaths';
import { installFromEntry, installLspServer, uninstallLspServer } from './lspInstallService';
import { readInstallState } from './lspInstallState';
import { getRegistryEntry } from './lspServerRegistry';
import type { LspServerId } from './lspServerTypes';

/** 构造假依赖：下载写占位文件，解包建标记目录；JRE 归档额外建 bin/java.exe */
function createFakeDeps(overrides: Partial<LspInstallDeps> = {}): LspInstallDeps {
	return {
		async download(_url, dest) {
			await fsp.mkdir(path.dirname(dest), { recursive: true });
			await fsp.writeFile(dest, 'archive-placeholder', 'utf-8');
		},
		async fetchChecksum() {
			return null;
		},
		async extractTarGz(archivePath, destDir) {
			await fsp.mkdir(destDir, { recursive: true });
			if (archivePath.includes('.tmp-jre-')) {
				await fsp.mkdir(path.join(destDir, 'bin'), { recursive: true });
				await fsp.writeFile(path.join(destDir, 'bin', 'java.exe'), '', 'utf-8');
			} else {
				await fsp.writeFile(path.join(destDir, 'installed.marker'), '', 'utf-8');
			}
		},
		async extractZip(_archivePath, destDir, stripRoot) {
			// info Windows 平台 JRE 为 zip 形态：带单一顶层目录，stripRoot 时应折叠出 bin/java.exe
			const target = stripRoot ? path.join(destDir, 'bin') : path.join(destDir, 'jre-root', 'bin');
			await fsp.mkdir(target, { recursive: true });
			await fsp.writeFile(path.join(target, 'java.exe'), '', 'utf-8');
		},
		...overrides,
	};
}

/** 文件是否存在 */
async function exists(target: string): Promise<boolean> {
	try {
		await fsp.access(target);
		return true;
	} catch {
		return false;
	}
}

describe('installLspServer', () => {
	let workDir = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lsp-install-'));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('安装成功后落位并写入 installed/enabled 状态', async () => {
		const state = await installLspServer('python', { userDataDir: workDir, deps: createFakeDeps() });
		expect(state).toMatchObject({ id: 'python', version: '1.40.2', status: 'installed', enabled: true });
		const installDir = serverInstallDirUnder(workDir, 'python', '1.40.2');
		await expect(exists(path.join(installDir, 'installed.marker'))).resolves.toBe(true);
		const persisted = await readInstallState(stateFileUnder(workDir));
		expect(persisted.servers.python?.status).toBe('installed');
	});

	it('无官方分发的条目直接拒绝且不产生状态', async () => {
		await expect(installLspServer('go', { userDataDir: workDir, deps: createFakeDeps() })).rejects.toThrow(/无官方分发/);
		const persisted = await readInstallState(stateFileUnder(workDir));
		expect(persisted.servers.go).toBeUndefined();
	});

	it('Node 版本不满足时在下载前拦截', async () => {
		const base = getRegistryEntry('python')!;
		const entry = { ...base, minNodeVersion: '999.0.0' };
		const download = jest.fn();
		await expect(
			installFromEntry(entry, { userDataDir: workDir, deps: createFakeDeps({ download }) })
		).rejects.toThrow(/999\.0\.0/);
		expect(download).not.toHaveBeenCalled();
	});

	it('下载失败时状态标记 failed 并保留错误原因', async () => {
		const deps = createFakeDeps({
			async download() {
				throw new Error('network down');
			},
		});
		await expect(installLspServer('python', { userDataDir: workDir, deps })).rejects.toThrow('network down');
		const persisted = await readInstallState(stateFileUnder(workDir));
		expect(persisted.servers.python).toMatchObject({ status: 'failed', error: 'network down' });
	});

	it('Java 安装会一并落位托管 JRE（无需用户 JDK）', async () => {
		await installLspServer('java', { userDataDir: workDir, platform: 'win32', arch: 'x64', deps: createFakeDeps() });
		const jreDir = jreInstallDirUnder(workDir, 'win32-x64', '21');
		await expect(exists(path.join(jreDir, 'bin', 'java.exe'))).resolves.toBe(true);
	});

	it('已安装且目录指纹一致时重复安装不再下载', async () => {
		await installLspServer('python', { userDataDir: workDir, deps: createFakeDeps() });
		const download = jest.fn(async (_url: string, dest: string) => {
			await fsp.mkdir(path.dirname(dest), { recursive: true });
			await fsp.writeFile(dest, 'archive-placeholder', 'utf-8');
		});
		const state = await installLspServer('python', {
			userDataDir: workDir,
			deps: createFakeDeps({ download }),
		});
		expect(download).not.toHaveBeenCalled();
		expect(state).toMatchObject({ status: 'installed', version: '1.40.2' });
	});

	it('安装目录指纹变化后重新下载', async () => {
		await installLspServer('python', { userDataDir: workDir, deps: createFakeDeps() });
		const installDir = serverInstallDirUnder(workDir, 'python', '1.40.2');
		// info 等待目录 mtime 变化后写入新文件，模拟产物被外部改动
		await new Promise((resolve) => setTimeout(resolve, 5));
		await fsp.writeFile(path.join(installDir, 'tampered.marker'), '', 'utf-8');
		const download = jest.fn(async (_url: string, dest: string) => {
			await fsp.mkdir(path.dirname(dest), { recursive: true });
			await fsp.writeFile(dest, 'archive-placeholder', 'utf-8');
		});
		await installLspServer('python', { userDataDir: workDir, deps: createFakeDeps({ download }) });
		expect(download).toHaveBeenCalledTimes(1);
	});

	it('卸载删除安装目录并复位状态', async () => {
		await installLspServer('python', { userDataDir: workDir, deps: createFakeDeps() });
		const installDir = serverInstallDirUnder(workDir, 'python', '1.40.2');
		await expect(exists(installDir)).resolves.toBe(true);
		await uninstallLspServer('python', workDir);
		await expect(exists(installDir)).resolves.toBe(false);
		const persisted = await readInstallState(stateFileUnder(workDir));
		expect(persisted.servers.python).toMatchObject({ status: 'not-installed', enabled: false });
	});

	it('卸载标识越界（../ 或指向根）时拒绝且不删除任何目录', async () => {
		// info 进程间调用可传入任意字符串，安全边界测试模拟越界形态（类型收窄仅存在于编译期）
		const sentinel = path.join(workDir, 'precious');
		await fsp.mkdir(sentinel, { recursive: true });
		await fsp.writeFile(path.join(sentinel, 'keep.txt'), 'x', 'utf-8');
		await expect(uninstallLspServer('../precious' as LspServerId, workDir)).rejects.toThrow(/非法的语言服务器标识/);
		await expect(uninstallLspServer('.' as LspServerId, workDir)).rejects.toThrow(/非法的语言服务器标识/);
		await expect(exists(path.join(sentinel, 'keep.txt'))).resolves.toBe(true);
	});
});
