import {
	buildExtensionFileMappings,
	EXT_FILE_SCHEME,
	extensionFileUri,
	normalizeExtensionRelativePath,
	stripDotSegments,
} from '../../../../../../agent-chat/src/extensions/extHostFileMap';

describe('normalizeExtensionRelativePath', () => {
	it('统一分隔符并去掉首尾斜杠', () => {
		expect(normalizeExtensionRelativePath('out\\extension.js')).toBe('out/extension.js');
		expect(normalizeExtensionRelativePath('/out/extension.js/')).toBe('out/extension.js');
		expect(normalizeExtensionRelativePath('package.json')).toBe('package.json');
	});
});

describe('stripDotSegments', () => {
	it('剥离 ./ 段（清单入口点写作 ./dist/xxx.js 的场景）', () => {
		expect(stripDotSegments('./dist/web/extension.js')).toBe('dist/web/extension.js');
		expect(stripDotSegments('./out/./extension.js')).toBe('out/extension.js');
	});

	it('反斜杠统一为 POSIX 分隔符', () => {
		expect(stripDotSegments('.\\dist\\extension.js')).toBe('dist/extension.js');
	});

	it('无 ./ 段时仅统一分隔符（首尾斜杠由 normalizeExtensionRelativePath 负责）', () => {
		expect(stripDotSegments('out/extension.js')).toBe('out/extension.js');
		expect(stripDotSegments('/out/')).toBe('/out/');
	});
});

describe('extensionFileUri', () => {
	it('按固定方案拼出虚拟 URI（含扩展 id 隔离）', () => {
		expect(extensionFileUri('demo.demo-ext', 'out/extension.js')).toBe(
			`${EXT_FILE_SCHEME}:///demo.demo-ext/out/extension.js`
		);
	});

	it('入参为反斜杠路径时同样归一', () => {
		expect(extensionFileUri('demo.demo-ext', 'out\\extension.js')).toBe(
			`${EXT_FILE_SCHEME}:///demo.demo-ext/out/extension.js`
		);
	});

	it('传入版本时插入版本段（升级后 URI 变化，不复用旧内容）', () => {
		expect(extensionFileUri('demo.demo-ext', 'out/extension.js', '1.2.3')).toBe(
			`${EXT_FILE_SCHEME}:///demo.demo-ext/1.2.3/out/extension.js`
		);
		expect(extensionFileUri('demo.demo-ext', 'out/extension.js', '1.2.3')).not.toBe(
			extensionFileUri('demo.demo-ext', 'out/extension.js', '1.2.4')
		);
	});
});

describe('buildExtensionFileMappings', () => {
	it('为每个文件产出宿主内路径 + 虚拟 URI，并按相对路径升序', () => {
		const mappings = buildExtensionFileMappings('demo.demo-ext', ['out/extension.js', 'package.json']);

		expect(mappings).toEqual([
			{ inner: '/out/extension.js', uri: `${EXT_FILE_SCHEME}:///demo.demo-ext/out/extension.js`, relative: 'out/extension.js' },
			{ inner: '/package.json', uri: `${EXT_FILE_SCHEME}:///demo.demo-ext/package.json`, relative: 'package.json' },
		]);
	});

	it('丢弃空路径与仅含分隔符的路径', () => {
		expect(buildExtensionFileMappings('demo.demo-ext', ['', '/', '\\', 'a.js'])).toEqual([
			{ inner: '/a.js', uri: `${EXT_FILE_SCHEME}:///demo.demo-ext/a.js`, relative: 'a.js' },
		]);
	});

	it('同一路径的不同书写形态去重（幂等注册）', () => {
		const mappings = buildExtensionFileMappings('demo.demo-ext', ['out/a.js', '/out/a.js', 'out\\a.js']);
		expect(mappings).toHaveLength(1);
		expect(mappings[0]!.inner).toBe('/out/a.js');
	});

	it('空文件列表返回空数组', () => {
		expect(buildExtensionFileMappings('demo.demo-ext', [])).toEqual([]);
	});

	it('传入版本时宿主内路径保持不带版本段，仅虚拟 URI 带版本', () => {
		const mappings = buildExtensionFileMappings('demo.demo-ext', ['out/extension.js'], '1.2.3');

		expect(mappings).toEqual([
			{
				inner: '/out/extension.js',
				uri: `${EXT_FILE_SCHEME}:///demo.demo-ext/1.2.3/out/extension.js`,
				relative: 'out/extension.js',
			},
		]);
	});
});
