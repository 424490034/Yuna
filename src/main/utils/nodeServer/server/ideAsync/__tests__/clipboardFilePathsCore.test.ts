/**
 * clipboardFilePathsCore 单测 — 系统剪贴板 CF_HDROP 缓冲解析：
 * 覆盖原始 UTF-16LE 双空终止列表、DROPFILES 头偏移列表、空/非法缓冲与去重。
 */

import { parseClipboardFilePaths } from '../clipboardFilePathsCore';

/** 构造原始 UTF-16LE 双空终止路径列表 */
function rawUtf16List(paths: string[]): Buffer {
	return Buffer.from(`${paths.join('\u0000')}\u0000\u0000`, 'utf16le');
}

/** 构造带 DROPFILES 头的宽字符路径缓冲（pFiles=20、fWide=1） */
function dropFilesBuffer(paths: string[]): Buffer {
	const list = rawUtf16List(paths);
	const header = Buffer.alloc(20);
	header.writeUInt32LE(20, 0);
	header.writeUInt8(1, 16);
	return Buffer.concat([header, list]);
}

describe('parseClipboardFilePaths（原始 UTF-16LE 列表）', () => {
	it('解析双空终止的单文件路径', () => {
		expect(parseClipboardFilePaths(rawUtf16List(['C:\\temp\\a.txt']))).toEqual(['C:\\temp\\a.txt']);
	});

	it('解析双空终止的多文件路径并保持顺序', () => {
		const buffer = rawUtf16List(['C:\\temp\\a.txt', 'D:\\work\\b.txt']);
		expect(parseClipboardFilePaths(buffer)).toEqual(['C:\\temp\\a.txt', 'D:\\work\\b.txt']);
	});

	it('忽略重复路径与首尾空白', () => {
		const buffer = rawUtf16List(['C:\\temp\\a.txt', ' C:\\temp\\a.txt ', 'D:\\b.txt']);
		expect(parseClipboardFilePaths(buffer)).toEqual(['C:\\temp\\a.txt', 'D:\\b.txt']);
	});

	it('跳过非法路径片段（非盘符绝对路径）', () => {
		const buffer = rawUtf16List(['C:\\temp\\a.txt', 'not-a-path', 'D:\\b.txt']);
		expect(parseClipboardFilePaths(buffer)).toEqual(['C:\\temp\\a.txt', 'D:\\b.txt']);
	});

	it('UNC 网络路径拒绝解析', () => {
		const buffer = rawUtf16List(['\\\\server\\share\\a.txt', 'C:\\temp\\a.txt']);
		expect(parseClipboardFilePaths(buffer)).toEqual(['C:\\temp\\a.txt']);
	});
});

describe('parseClipboardFilePaths（DROPFILES 头）', () => {
	it('按 pFiles 偏移解析宽字符列表', () => {
		const buffer = dropFilesBuffer(['C:\\temp\\a.txt', 'D:\\work\\b.txt']);
		expect(parseClipboardFilePaths(buffer)).toEqual(['C:\\temp\\a.txt', 'D:\\work\\b.txt']);
	});

	it('fWide=0（ANSI 列表）不按宽字符误读', () => {
		const buffer = dropFilesBuffer(['C:\\temp\\a.txt']);
		buffer.writeUInt32LE(0, 16);
		expect(parseClipboardFilePaths(buffer)).toEqual([]);
	});
});

describe('parseClipboardFilePaths（异常输入）', () => {
	it('空/缺失缓冲返回空数组', () => {
		expect(parseClipboardFilePaths(null)).toEqual([]);
		expect(parseClipboardFilePaths(undefined)).toEqual([]);
		expect(parseClipboardFilePaths(Buffer.alloc(0))).toEqual([]);
	});

	it('无效偏移不越界读取', () => {
		const buffer = Buffer.alloc(24);
		buffer.writeUInt32LE(0xffff, 0);
		buffer.writeUInt8(1, 16);
		expect(parseClipboardFilePaths(buffer)).toEqual([]);
	});

	it('仅空终止符返回空数组', () => {
		expect(parseClipboardFilePaths(Buffer.from('\u0000\u0000', 'utf16le'))).toEqual([]);
	});
});
