/**
 * clipboardFilePathBufferCore 单测 — CF_HDROP 缓冲构造与平台写入分支。
 */

import { buildClipboardFileDropBuffer, writeClipboardFilePaths } from '../clipboardFilePathBufferCore';

/** 解析缓冲中的 DROPFILES 头偏移 */
function headerOffset(buffer: Buffer): number {
	return buffer.readUInt32LE(0);
}

/** 解析缓冲中的宽字符标记 */
function wideFlag(buffer: Buffer): number {
	return buffer.readInt32LE(16);
}

describe('buildClipboardFileDropBuffer', () => {
	it('构造 DROPFILES 头 + 双空终止 UTF-16LE 路径列表', () => {
		const buffer = buildClipboardFileDropBuffer(['C:\\proj\\a.ts', 'D:\\data\\b.txt']);
		expect(headerOffset(buffer)).toBe(20);
		expect(wideFlag(buffer)).toBe(1);
		const text = buffer.subarray(20).toString('utf16le');
		expect(text).toBe('C:\\proj\\a.ts\u0000D:\\data\\b.txt\u0000\u0000');
	});

	it('空列表返回空缓冲', () => {
		expect(buildClipboardFileDropBuffer([]).length).toBe(0);
	});

	it('路径去重且丢弃空串', () => {
		const buffer = buildClipboardFileDropBuffer(['C:\\a.ts', ' C:\\a.ts ', '', 'C:\\b.ts']);
		const text = buffer.subarray(20).toString('utf16le');
		expect(text).toBe('C:\\a.ts\u0000C:\\b.ts\u0000\u0000');
	});
});

describe('writeClipboardFilePaths', () => {
	it('非 Windows 平台跳过写入', () => {
		const writeBuffer = jest.fn();
		expect(writeClipboardFilePaths('darwin', writeBuffer, ['/tmp/a.ts'])).toBe(false);
		expect(writeBuffer).not.toHaveBeenCalled();
	});

	it('Windows 平台以 FileNameW 写入缓冲', () => {
		const writeBuffer = jest.fn();
		expect(writeClipboardFilePaths('win32', writeBuffer, ['C:\\a.ts'])).toBe(true);
		expect(writeBuffer).toHaveBeenCalledTimes(1);
		expect(writeBuffer.mock.calls[0][0]).toBe('FileNameW');
		expect(Buffer.isBuffer(writeBuffer.mock.calls[0][1])).toBe(true);
	});

	it('空路径不写入', () => {
		const writeBuffer = jest.fn();
		expect(writeClipboardFilePaths('win32', writeBuffer, [])).toBe(false);
		expect(writeBuffer).not.toHaveBeenCalled();
	});

	it('写入抛错时返回 false', () => {
		const writeBuffer = jest.fn(() => {
			throw new Error('clipboard busy');
		});
		expect(writeClipboardFilePaths('win32', writeBuffer, ['C:\\a.ts'])).toBe(false);
	});
});
