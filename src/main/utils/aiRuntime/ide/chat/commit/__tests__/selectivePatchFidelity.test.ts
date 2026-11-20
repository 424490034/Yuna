/**
 * 补丁保真单元测试：符号链接、模式变更与路径编码/回读。
 */

import {
	encodeGitDiffPath,
	formatDiffGitHeader,
	formatTextPatch,
	pathNeedsQuoting,
	splitDiffGitHeaderPaths,
} from '../selectivePatchCore';

describe('selectivePatchCore 保真', () => {
	it('符号链接补丁保留 120000 与目标文本', () => {
		const patch = formatTextPatch('link.txt', null, { text: 'target.txt', mode: '120000' });
		expect(patch).toContain('new file mode 120000');
		expect(patch).toContain('+target.txt');
		expect(patch).toContain('\\ No newline at end of file');
	});

	it('仅模式变更时不产生内容行', () => {
		const patch = formatTextPatch(
			'tool.sh',
			{ text: 'echo hi\n', mode: '100644' },
			{ text: 'echo hi\n', mode: '100755' },
		);
		expect(patch).toContain('old mode 100644');
		expect(patch).toContain('new mode 100755');
		expect(patch).not.toContain('@@');
	});
});

describe('selectivePatchCore 路径编码', () => {
	it('Unicode 文件名逐字保留，不按字节做八进制转义', () => {
		const path = 'a/中文😀cafe\u0301.txt';
		expect(encodeGitDiffPath(path)).toBe(path);
		expect(pathNeedsQuoting(path)).toBe(false);
	});

	it('引号、反斜杠与控制字符按 C 风格转义并整体加引号', () => {
		expect(encodeGitDiffPath('a/has"quote.txt')).toBe('"a/has\\"quote.txt"');
		expect(encodeGitDiffPath('a/back\\slash.txt')).toBe('"a/back\\\\slash.txt"');
		expect(encodeGitDiffPath('a/tab\there.txt')).toBe('"a/tab\\there.txt"');
		expect(encodeGitDiffPath('a/ctl\u0001.txt')).toBe('"a/ctl\\001.txt"');
		expect(pathNeedsQuoting('a/has"quote.txt')).toBe(true);
	});

	it('含空格的路径保持逐字头并能按 b/ 边界回读为同一路径', () => {
		expect(formatDiffGitHeader('has space.txt', 'has space.txt')).toBe(
			'diff --git a/has space.txt b/has space.txt',
		);
		expect(splitDiffGitHeaderPaths('a/has space.txt b/has space.txt')).toEqual([
			'a/has space.txt',
			'b/has space.txt',
		]);
	});

	it('逐字头无法回读时回退为 C 引号头', () => {
		expect(formatDiffGitHeader('has"quote.txt', 'has"quote.txt')).toBe(
			'diff --git "a/has\\"quote.txt" "b/has\\"quote.txt"',
		);
	});

	it('Unicode 文件名在补丁头与标记行中保持一致', () => {
		const patch = formatTextPatch('中文😀.txt', null, { text: 'x\n', mode: '100644' });
		expect(patch.startsWith('diff --git a/中文😀.txt b/中文😀.txt\n')).toBe(true);
		expect(patch).toContain('+++ b/中文😀.txt\n');
	});
});
