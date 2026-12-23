/**
 * searchMatchColumns 单测：rg 字节偏移 → Monaco 列（1-based UTF-16）的换算语义。
 */
import { byteOffsetToColumn } from '../../../../../../agent-chat/src/utils/searchMatchColumns';

describe('byteOffsetToColumn', () => {
	it('ASCII 行：字节偏移 + 1 即列', () => {
		expect(byteOffsetToColumn('const foo = 1;', 6)).toBe(7);
	});

	it('多字节行：按 UTF-16 码元换算（中文 1 字 3 字节 → 1 码元）', () => {
		const line = '身份证有效期';
		expect(byteOffsetToColumn(line, 0)).toBe(1);
		// '身份证' 共 9 字节，偏移 9 处对应第 4 个码元
		expect(byteOffsetToColumn(line, 9)).toBe(4);
	});

	it('偏移为 0 或负数回落列 1', () => {
		expect(byteOffsetToColumn('abc', 0)).toBe(1);
		expect(byteOffsetToColumn('abc', -5)).toBe(1);
	});

	it('偏移超过整行长度回落行尾 + 1', () => {
		expect(byteOffsetToColumn('abc', 999)).toBe(4);
	});
});
