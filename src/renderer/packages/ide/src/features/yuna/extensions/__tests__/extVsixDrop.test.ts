import { isVsixPath, resolveVsixDropPath } from '../../../../../../agent-chat/src/extensions/extVsixDrop';

/** 构造仅带名称的伪 File（解析依赖壳层桥，不读文件内容） */
function fakeFile(name: string): File {
	return { name } as File;
}

/** 以「文件名 → 绝对路径」映射构造壳层桥 */
function bridgeOf(map: Record<string, string>): (file: File) => string | null {
	return (file: File) => map[file.name] ?? null;
}

describe('isVsixPath', () => {
	it('接受 .vsix 后缀（大小写不敏感）', () => {
		expect(isVsixPath('/tmp/demo.vsix')).toBe(true);
		expect(isVsixPath('C:\\tmp\\Demo.VSIX')).toBe(true);
	});

	it('拒绝其它后缀与空串', () => {
		expect(isVsixPath('/tmp/demo.zip')).toBe(false);
		expect(isVsixPath('/tmp/demo.vsix.bak')).toBe(false);
		expect(isVsixPath('')).toBe(false);
	});
});

describe('resolveVsixDropPath', () => {
	it('取第一个 .vsix 的绝对路径', () => {
		const result = resolveVsixDropPath(
			[fakeFile('readme.md'), fakeFile('demo.vsix')],
			bridgeOf({ 'readme.md': '/tmp/readme.md', 'demo.vsix': '/tmp/demo.vsix' })
		);
		expect(result).toEqual({ path: '/tmp/demo.vsix', fileCount: 2 });
	});

	it('落点无 .vsix 时返回 null 且保留文件数（供提示区分）', () => {
		const result = resolveVsixDropPath(
			[fakeFile('a.zip')],
			bridgeOf({ 'a.zip': '/tmp/a.zip' })
		);
		expect(result).toEqual({ path: null, fileCount: 1 });
	});

	it('壳层桥不可用时返回 null（不静默假定路径）', () => {
		expect(resolveVsixDropPath([fakeFile('demo.vsix')], undefined)).toEqual({ path: null, fileCount: 1 });
	});

	it('桥返回 null（无法解析绝对路径）时跳过该文件', () => {
		expect(resolveVsixDropPath([fakeFile('demo.vsix')], () => null)).toEqual({ path: null, fileCount: 1 });
	});

	it('空落点返回 null 与 0', () => {
		expect(resolveVsixDropPath([], bridgeOf({}))).toEqual({ path: null, fileCount: 0 });
	});
});
