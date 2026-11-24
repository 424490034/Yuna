/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildJdtLaunchSpec, findLauncherJar, jdtConfigDirName } from './lspJavaCommand';
import { getRegistryEntry } from './lspServerRegistry';

describe('jdtConfigDirName', () => {
	it('按平台选择 configuration 目录', () => {
		expect(jdtConfigDirName('win32')).toBe('config_win');
		expect(jdtConfigDirName('darwin')).toBe('config_mac');
		expect(jdtConfigDirName('linux')).toBe('config_linux');
	});
});

describe('buildJdtLaunchSpec', () => {
	it('使用托管 java 并透传 application / launcher / configuration / data', () => {
		const spec = buildJdtLaunchSpec({
			javaExecutable: 'D:/jre/bin/java.exe',
			launcherJar: 'D:/jdt/plugins/org.eclipse.equinox.launcher_1.6.700.jar',
			configurationDir: 'D:/jdt/config_win',
			dataDir: 'D:/data',
		});
		expect(spec.command).toBe('D:/jre/bin/java.exe');
		expect(spec.args).toEqual(
			expect.arrayContaining([
				'-Declipse.application=org.eclipse.jdt.ls.core.id1',
				'-Dosgi.bundles.defaultStartLevel=4',
				'-Xmx1G',
				// info JDK 21 运行 JDT LS 的必备模块与反射开放项
				'--add-modules=ALL-SYSTEM',
				'--add-opens',
				'java.base/java.util=ALL-UNNAMED',
				'-jar',
				'D:/jdt/plugins/org.eclipse.equinox.launcher_1.6.700.jar',
				'-configuration',
				'D:/jdt/config_win',
				'-data',
				'D:/data',
			])
		);
		// info --add-opens 需成对出现（每次一个 参数+值）
		const addOpensIndex = spec.args.indexOf('--add-opens');
		expect(addOpensIndex).toBeGreaterThan(-1);
		expect(spec.args[addOpensIndex + 1]).toBe('java.base/java.util=ALL-UNNAMED');
		expect(spec.args.lastIndexOf('--add-opens')).toBeGreaterThan(addOpensIndex);
	});
});

describe('findLauncherJar', () => {
	let workDir = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lsp-jdt-'));
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('在 plugins 目录中按通配符匹配 launcher jar（版本号不硬编码）', async () => {
		const plugins = path.join(workDir, 'plugins');
		await fsp.mkdir(plugins, { recursive: true });
		await fsp.writeFile(path.join(plugins, 'org.eclipse.equinox.launcher_1.6.700.jar'), '', 'utf-8');
		await fsp.writeFile(path.join(plugins, 'org.eclipse.other_1.0.0.jar'), '', 'utf-8');
		await expect(findLauncherJar(workDir, 'plugins/org.eclipse.equinox.launcher_*.jar')).resolves.toBe(
			path.join(plugins, 'org.eclipse.equinox.launcher_1.6.700.jar')
		);
	});

	it('多个 launcher 版本时取字典序最后一个', async () => {
		const plugins = path.join(workDir, 'plugins');
		await fsp.mkdir(plugins, { recursive: true });
		await fsp.writeFile(path.join(plugins, 'org.eclipse.equinox.launcher_1.6.700.jar'), '', 'utf-8');
		await fsp.writeFile(path.join(plugins, 'org.eclipse.equinox.launcher_1.6.900.jar'), '', 'utf-8');
		await expect(findLauncherJar(workDir, 'plugins/org.eclipse.equinox.launcher_*.jar')).resolves.toBe(
			path.join(plugins, 'org.eclipse.equinox.launcher_1.6.900.jar')
		);
	});

	it('注册表声明的 glob 必须能命中真实文件名（防模式与实现再次错配）', async () => {
		const entry = getRegistryEntry('java')!;
		const plugins = path.join(workDir, 'plugins');
		await fsp.mkdir(plugins, { recursive: true });
		// info 文件名取自 JDT LS 实际归档中的 launcher jar 形态
		const realName = 'org.eclipse.equinox.launcher_1.6.900.v20240613-2013.jar';
		await fsp.writeFile(path.join(plugins, realName), '', 'utf-8');
		await expect(findLauncherJar(workDir, entry.launcherGlob!)).resolves.toBe(path.join(plugins, realName));
	});

	it('目录缺失或无匹配时返回 null', async () => {
		await expect(findLauncherJar(workDir, 'plugins/org.eclipse.equinox.launcher_*.jar')).resolves.toBeNull();
	});

	it('重复定位命中指纹缓存，不重复扫描目录', async () => {
		const plugins = path.join(workDir, 'plugins');
		await fsp.mkdir(plugins, { recursive: true });
		await fsp.writeFile(path.join(plugins, 'org.eclipse.equinox.launcher_1.6.700.jar'), '', 'utf-8');
		const spy = jest.spyOn(fsp, 'readdir');
		try {
			const first = await findLauncherJar(workDir, 'plugins/org.eclipse.equinox.launcher_*.jar');
			const second = await findLauncherJar(workDir, 'plugins/org.eclipse.equinox.launcher_*.jar');
			expect(first).toBe(path.join(plugins, 'org.eclipse.equinox.launcher_1.6.700.jar'));
			expect(second).toBe(first);
			expect(spy).toHaveBeenCalledTimes(1);
		} finally {
			spy.mockRestore();
		}
	});

	it('目录内容变化后缓存失效并重新定位', async () => {
		const plugins = path.join(workDir, 'plugins');
		await fsp.mkdir(plugins, { recursive: true });
		await fsp.writeFile(path.join(plugins, 'org.eclipse.equinox.launcher_1.6.700.jar'), '', 'utf-8');
		const glob = 'plugins/org.eclipse.equinox.launcher_*.jar';
		await expect(findLauncherJar(workDir, glob)).resolves.toBe(path.join(plugins, 'org.eclipse.equinox.launcher_1.6.700.jar'));
		// info 等待目录 mtime 变化后再写入新版本，模拟升级安装
		await new Promise((resolve) => setTimeout(resolve, 5));
		await fsp.writeFile(path.join(plugins, 'org.eclipse.equinox.launcher_1.6.900.jar'), '', 'utf-8');
		await expect(findLauncherJar(workDir, glob)).resolves.toBe(path.join(plugins, 'org.eclipse.equinox.launcher_1.6.900.jar'));
	});
});
