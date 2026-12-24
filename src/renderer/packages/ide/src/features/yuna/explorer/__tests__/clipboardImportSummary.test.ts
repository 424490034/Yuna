/**
 * clipboardImportSummary 单测 — 系统剪贴板导入确认清单：
 * 文件名取末段、限条展示、溢出计数与目标相对目录透传。
 */

import { clipboardEntryName, summarizeClipboardImport } from '../../../../../../agent-chat/src/explorer/clipboardImportSummary';

describe('clipboardEntryName', () => {
	it('兼容 Windows 反斜杠与 POSIX 正斜杠路径', () => {
		expect(clipboardEntryName('C:\\temp\\a.txt')).toBe('a.txt');
		expect(clipboardEntryName('/home/user/b.ts')).toBe('b.ts');
		expect(clipboardEntryName('D:\\work\\dir\\')).toBe('dir');
	});
});

describe('summarizeClipboardImport', () => {
	it('列出文件名并透传目标相对目录', () => {
		const summary = summarizeClipboardImport(['C:\\temp\\a.txt', 'D:\\work\\b.ts'], 'src/components');
		expect(summary.names).toEqual(['a.txt', 'b.ts']);
		expect(summary.overflowCount).toBe(0);
		expect(summary.destRel).toBe('src/components');
	});

	it('超过上限时截断并给出溢出数量', () => {
		const paths = Array.from({ length: 23 }, (_, index) => `C:\\temp\\file-${index}.ts`);
		const summary = summarizeClipboardImport(paths, '');
		expect(summary.names).toHaveLength(20);
		expect(summary.names[0]).toBe('file-0.ts');
		expect(summary.names[19]).toBe('file-19.ts');
		expect(summary.overflowCount).toBe(3);
		expect(summary.destRel).toBe('');
	});

	it('根目录空相对路径保持空串（由调用方展示根标记）', () => {
		expect(summarizeClipboardImport(['C:\\temp\\a.txt'], '').destRel).toBe('');
	});
});
