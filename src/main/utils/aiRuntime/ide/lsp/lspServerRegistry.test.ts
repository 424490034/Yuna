import { getRegistryEntry, LSP_SERVER_REGISTRY, platformKey, registryExtensions, resolveDownloadUrl } from './lspServerRegistry';

describe('LSP_SERVER_REGISTRY', () => {
	it('四项标识唯一且扩展名映射非空', () => {
		const ids = LSP_SERVER_REGISTRY.map((entry) => entry.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(ids).toEqual(expect.arrayContaining(['python', 'typescript', 'go', 'java']));
		for (const entry of LSP_SERVER_REGISTRY) {
			expect(Object.keys(entry.extensionToLanguage).length).toBeGreaterThan(0);
		}
	});

	it('python 声明基于 Node 的自包含启动命令', () => {
		const entry = getRegistryEntry('python')!;
		expect(entry.license).toBe('MIT');
		expect(entry.managedRuntime).toBeUndefined();
		expect(entry.extensionToLanguage['.py']).toBe('python');
	});

	it('java 声明托管 JRE、启动器 glob、官方校验文件与真实归档地址', () => {
		const entry = getRegistryEntry('java')!;
		expect(entry.managedRuntime).toBe('jre');
		expect(entry.launcherGlob).toContain('org.eclipse.equinox.launcher_');
		expect(entry.license).toBe('EPL-2.0');
		// info 实测 1.61.0 目录内归档名为 jdt-language-server-1.61.0-<时间戳>.tar.gz，无 latest 别名
		expect(entry.downloads.default).toBe(
			'https://download.eclipse.org/jdtls/milestones/1.61.0/jdt-language-server-1.61.0-202609031315.tar.gz'
		);
		expect(entry.checksumUrl).toBe(`${entry.downloads.default}.sha256`);
	});

	it('go 无官方通用预编译分发：不提供自动下载但保留探测与扩展名', () => {
		const entry = getRegistryEntry('go')!;
		expect(entry.autoDownload).toBe(false);
		expect(entry.downloads).toEqual({});
		expect(entry.intentProbe).toContain('go');
		expect(entry.extensionToLanguage['.go']).toBe('go');
	});
});

describe('resolveDownloadUrl', () => {
	it('平台键优先，回落 default', () => {
		expect(resolveDownloadUrl({ ...LSP_SERVER_REGISTRY[0]!, downloads: { default: 'a', 'win32-x64': 'b' } }, 'win32-x64')).toBe('b');
		expect(resolveDownloadUrl(LSP_SERVER_REGISTRY[0]!, 'linux-arm64')).toBe('https://registry.npmjs.org/basedpyright/-/basedpyright-1.40.2.tgz');
	});

	it('无可用地址时返回 null（gopls）', () => {
		expect(resolveDownloadUrl(getRegistryEntry('go')!)).toBeNull();
	});
});

describe('registryExtensions', () => {
	it('返回该条目声明的扩展名集合', () => {
		expect(registryExtensions(getRegistryEntry('typescript')!)).toEqual(
			expect.arrayContaining(['.ts', '.tsx', '.js', '.jsx'])
		);
	});
});

describe('platformKey', () => {
	it('由平台与架构拼成', () => {
		expect(platformKey()).toBe(`${process.platform}-${process.arch}`);
	});
});
