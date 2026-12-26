/**
 * fileIconsAsset 单测：资源管理器图标字体资源必须是完整的二进制 WOFF 字体，
 * 避免复制或转码流程按文本读写字体后出现全量「豆腐块」图标。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** 图标字体文件路径（与 fileIcons.tsx 的字体导入指向同一份资源） */
const FONT_PATH = path.resolve(
	__dirname,
	'../../vendor/renderer/packages/ide/src/assets/fonts/seti.woff',
);

/** WOFF 头长度（字节） */
const WOFF_HEADER_SIZE = 44;
/** WOFF 表目录单项长度（字节） */
const WOFF_TABLE_ENTRY_SIZE = 20;
/** 文本转码损坏时高位字节会被替换成的 U+FFFD 编码 */
const REPLACEMENT_CHAR_BYTES = Buffer.from([0xef, 0xbf, 0xbd]);

describe('资源管理器图标字体资源', () => {
	it('是二进制完整、表目录范围合法的 WOFF 字体', () => {
		const font = readFileSync(FONT_PATH);

		// WOFF 文件头与声明长度必须和实际内容一致
		expect(font.subarray(0, 4).toString('latin1')).toBe('wOFF');
		expect(font.readUInt32BE(8)).toBe(font.length);
		expect(font.length).toBeGreaterThan(WOFF_HEADER_SIZE);

		// 表目录数量与每张表的偏移/长度都必须落在文件范围内
		const tableCount = font.readUInt16BE(12);
		expect(tableCount).toBeGreaterThan(0);
		expect(WOFF_HEADER_SIZE + tableCount * WOFF_TABLE_ENTRY_SIZE).toBeLessThanOrEqual(
			font.length,
		);
		for (let index = 0; index < tableCount; index += 1) {
			const entry = WOFF_HEADER_SIZE + index * WOFF_TABLE_ENTRY_SIZE;
			const offset = font.readUInt32BE(entry + 4);
			const compressedLength = font.readUInt32BE(entry + 8);
			const originalLength = font.readUInt32BE(entry + 12);
			expect(compressedLength).toBeGreaterThan(0);
			expect(compressedLength).toBeLessThanOrEqual(originalLength);
			expect(offset + compressedLength).toBeLessThanOrEqual(font.length);
		}

		// 真实二进制字体不应含文本解码失败产生的替换字符
		expect(font.includes(REPLACEMENT_CHAR_BYTES)).toBe(false);
	});
});
