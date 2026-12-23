/**
 * incrementalNaming — 重名增量命名策略测试：
 * 覆盖 simple / smart / disabled 三种语义及文件、目录、点开头文件等边界。
 */

import {
	incrementalEntryName,
	resolveIncrementalName,
	type IncrementalNamingMode,
} from '../../../../../../agent-chat/src/vendor/shared/ide/incrementalNaming';

/** 便捷断言：按序数取智能候选 */
function smart(name: string, ordinal: number): string {
	return incrementalEntryName(name, ordinal, 'smart');
}

describe('smart 策略（智能递增）', () => {
	test('普通文件在扩展名前插入序号', () => {
		expect(smart('file.txt', 1)).toBe('file.1.txt');
		expect(smart('file.txt', 2)).toBe('file.2.txt');
	});

	test('多段扩展仅按最后一段扩展名拆分', () => {
		expect(smart('archive.tar.gz', 1)).toBe('archive.tar.1.gz');
		expect(smart('component.spec.ts', 2)).toBe('component.spec.2.ts');
	});

	test('已带数字后缀时从 N+1 继续递增', () => {
		expect(smart('file.1.txt', 1)).toBe('file.2.txt');
		expect(smart('file.9.txt', 2)).toBe('file.11.txt');
	});

	test('无扩展名文件直接追加序号', () => {
		expect(smart('file', 1)).toBe('file.1');
		expect(smart('file', 3)).toBe('file.3');
	});

	test('目录与文件同规则（调用方不额外区分）', () => {
		expect(smart('src', 1)).toBe('src.1');
		expect(smart('src.2', 1)).toBe('src.3');
	});

	test('点开头文件视为无扩展名，序号追加在末尾', () => {
		expect(smart('.gitignore', 1)).toBe('.gitignore.1');
		expect(smart('.gitignore.1', 1)).toBe('.gitignore.2');
	});
});

describe('simple 策略', () => {
	test('生成 copy 后缀并按序数递增', () => {
		expect(incrementalEntryName('a.ts', 1, 'simple')).toBe('a - copy.ts');
		expect(incrementalEntryName('a.ts', 2, 'simple')).toBe('a - copy 2.ts');
		expect(incrementalEntryName('src', 2, 'simple')).toBe('src - copy 2');
	});
});

describe('resolveIncrementalName 集合解析', () => {
	test('原名空闲时直接返回原名', () => {
		expect(resolveIncrementalName('a.ts', new Set(), 'smart')).toBe('a.ts');
	});

	test('smart 跳过已占用候选', () => {
		const taken = new Set(['a.ts', 'a.1.ts', 'a.2.ts']);
		expect(resolveIncrementalName('a.ts', taken, 'smart')).toBe('a.3.ts');
	});

	test('simple 跳过已占用候选', () => {
		const taken = new Set(['a.ts', 'a - copy.ts', 'a - copy 2.ts']);
		expect(resolveIncrementalName('a.ts', taken, 'simple')).toBe('a - copy 3.ts');
	});

	test('disabled 冲突时返回 null，不自动改名', () => {
		const mode: IncrementalNamingMode = 'disabled';
		expect(resolveIncrementalName('a.ts', new Set(['a.ts']), mode)).toBeNull();
		expect(resolveIncrementalName('b.ts', new Set(['a.ts']), mode)).toBe('b.ts');
	});
});
