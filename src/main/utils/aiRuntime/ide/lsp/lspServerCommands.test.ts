/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { getRegistryEntry } from './lspServerRegistry';
import { buildScopedConfig } from './lspServerCommands';

describe('buildScopedConfig（JS 形态）', () => {
	it('以 Electron 内置 Node 运行并以 ELECTRON_RUN_AS_NODE 隔离，不依赖用户 Node', () => {
		const entry = getRegistryEntry('python')!;
		const config = buildScopedConfig({ entry, installDir: 'D:/ls/python/1.40.2', execPath: 'D:/app/yuna.exe' });
		expect(config).not.toBeNull();
		expect(config!.command).toBe('D:/app/yuna.exe');
		expect(config?.args?.[0]).toBe(path.join('D:/ls/python/1.40.2', 'langserver.index.js'));
		expect(config?.args).toContain('--stdio');
		expect(config!.env).toEqual({ ELECTRON_RUN_AS_NODE: '1' });
		expect(config!.scope).toBe('downloaded');
		expect(config!.extensionToLanguage['.py']).toBe('python');
	});

	it('typescript 条目指向包内 cli.mjs', () => {
		const entry = getRegistryEntry('typescript')!;
		const config = buildScopedConfig({ entry, installDir: '/ls/ts', execPath: '/app/electron' });
		expect(config?.args?.[0]).toBe(path.join('/ls/ts', 'lib/cli.mjs'));
	});
});

describe('buildScopedConfig（Java 形态）', () => {
	let workDir = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lsp-cmd-'));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('使用托管 JRE 的 java 并组装 JDT 启动参数', async () => {
		const jreDir = path.join(workDir, 'jre');
		await fsp.mkdir(path.join(jreDir, 'bin'), { recursive: true });
		await fsp.writeFile(path.join(jreDir, 'bin', 'java.exe'), '', 'utf-8');
		const entry = getRegistryEntry('java')!;
		const config = buildScopedConfig({
			entry,
			installDir: 'D:/ls/java/1.61.0',
			jreDir,
			launcherJar: 'D:/ls/java/1.61.0/plugins/org.eclipse.equinox.launcher_1.6.700.jar',
			platform: 'win32',
		});
		expect(config!.command).toBe(path.join(jreDir, 'bin', 'java.exe'));
		expect(config!.args).toEqual(
			expect.arrayContaining([
				'-Declipse.application=org.eclipse.jdt.ls.core.id1',
				'-jar',
				'D:/ls/java/1.61.0/plugins/org.eclipse.equinox.launcher_1.6.700.jar',
			])
		);
	});

	it('缺少托管 JRE 或 launcher 时返回 null（不回落系统 java）', async () => {
		const entry = getRegistryEntry('java')!;
		expect(
			buildScopedConfig({ entry, installDir: 'D:/ls/java/1.61.0', jreDir: path.join(workDir, 'none'), launcherJar: 'x.jar' })
		).toBeNull();
		expect(buildScopedConfig({ entry, installDir: 'D:/ls/java/1.61.0', jreDir: workDir, launcherJar: null })).toBeNull();
	});
});

describe('buildScopedConfig（无分发条目）', () => {
	it('gopls 无官方分发，不产生配置', () => {
		const entry = getRegistryEntry('go')!;
		expect(buildScopedConfig({ entry, installDir: 'D:/ls/go' })).toBeNull();
	});
});
