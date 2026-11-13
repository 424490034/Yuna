/**
 * fileComparers 单测 — 四态字典序：default 自然数字/大小写混排、upper/lower 首字符分组、unicode 码元序。
 */

import { compareFileExtensions, compareFileNames, compareFileNamesDefault } from '../fileComparers';

/** 按比较器对名称数组排序 */
function sortNames(names: string[], mode: Parameters<typeof compareFileNames>[2]): string[] {
	return [...names].sort((a, b) => compareFileNames(a, b, mode));
}

describe('compareFileNames default（自然数字 + 大小写混排）', () => {
	it('数字自然排序：file2 排在 file10 之前', () => {
		expect(sortNames(['file10.ts', 'file2.ts', 'file1.ts'], 'default')).toEqual([
			'file1.ts',
			'file2.ts',
			'file10.ts',
		]);
	});

	it('大小写混排：大小写等价时按 UTF-16 码元消歧（大写在前）', () => {
		expect(sortNames(['b.ts', 'A.ts', 'a.ts'], 'default')).toEqual(['A.ts', 'a.ts', 'b.ts']);
	});

	it('等值消歧按码元而非长度：foo01 在 foo1 之前', () => {
		expect(compareFileNames('foo01', 'foo1', 'default')).toBeLessThan(0);
		expect(compareFileNames('foo1', 'foo01', 'default')).toBeGreaterThan(0);
	});

	it('default 包装入口与显式 default 一致', () => {
		expect(compareFileNamesDefault('file2.ts', 'file10.ts')).toBe(
			compareFileNames('file2.ts', 'file10.ts', 'default'),
		);
	});
});

describe('compareFileNames upper（大写名在前）', () => {
	it('大写组整体排在前面，组内按 default 比较', () => {
		expect(sortNames(['b.ts', 'A.ts', 'a.ts', 'B.ts'], 'upper')).toEqual(['A.ts', 'B.ts', 'a.ts', 'b.ts']);
	});

	it('组内保留数字自然排序', () => {
		expect(sortNames(['B10.ts', 'b2.ts', 'A2.ts'], 'upper')).toEqual(['A2.ts', 'B10.ts', 'b2.ts']);
	});
});

describe('compareFileNames lower（小写名在前）', () => {
	it('小写组整体排在前面，组内按 default 比较', () => {
		expect(sortNames(['A.ts', 'b.ts', 'a.ts', 'B.ts'], 'lower')).toEqual(['a.ts', 'b.ts', 'A.ts', 'B.ts']);
	});
});

describe('compareFileNames unicode（UTF-16 码元序）', () => {
	it('无数字自然排序：file10 排在 file2 之前', () => {
		expect(sortNames(['file2.ts', 'file10.ts'], 'unicode')).toEqual(['file10.ts', 'file2.ts']);
	});

	it('区分大小写：大写字母整体在前', () => {
		expect(sortNames(['a.ts', 'B.ts', 'A.ts'], 'unicode')).toEqual(['A.ts', 'B.ts', 'a.ts']);
	});
});

describe('compareFileExtensions 四态变体', () => {
	it('扩展名优先于完整文件名', () => {
		expect(compareFileExtensions('z.a', 'a.b', 'default')).toBeLessThan(0);
	});

	it('upper 模式：点号后大写扩展名在前', () => {
		expect(compareFileExtensions('a.ts', 'b.TS', 'upper')).toBeGreaterThan(0);
	});

	it('unicode 模式：按扩展名码元比较', () => {
		expect(compareFileExtensions('a.Z', 'b.a', 'unicode')).toBeLessThan(0);
	});

	it('扩展名相同回落完整文件名比较', () => {
		expect(compareFileExtensions('b.ts', 'a.ts', 'default')).toBeGreaterThan(0);
	});
});
