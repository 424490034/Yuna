/**
 * pathUtils 测试 — 路径归一、末段名、目录、扩展名与父目录的统一语义：
 * 兼容正反斜杠、空段与 dotfile，保证各调用方判定一致。
 */

import { baseNameOf, dirNameOf, extNameOf, normalizeRel, parentRelOf } from '../../../../../../agent-chat/src/explorer/pathUtils';

describe('normalizeRel', () => {
	it('反斜杠归一为正斜杠且保留首尾结构', () => {
		expect(normalizeRel('a\\b\\c.ts')).toBe('a/b/c.ts');
		expect(normalizeRel('/a/b/')).toBe('/a/b/');
	});
});

describe('baseNameOf', () => {
	it('取末段并兼容两种分隔符', () => {
		expect(baseNameOf('src/a.ts')).toBe('a.ts');
		expect(baseNameOf('src\\a.ts')).toBe('a.ts');
		expect(baseNameOf('a.ts')).toBe('a.ts');
	});

	it('忽略尾部空段；空串返回原串', () => {
		expect(baseNameOf('src/')).toBe('src');
		expect(baseNameOf('')).toBe('');
	});
});

describe('dirNameOf / parentRelOf', () => {
	it('去掉末段返回相对目录', () => {
		expect(dirNameOf('src/a.ts')).toBe('src');
		expect(dirNameOf('a\\b\\c.ts')).toBe('a/b');
		expect(dirNameOf('c.ts')).toBe('');
	});

	it('父目录与目录语义一致，空串入参返回空串', () => {
		expect(parentRelOf('src/a.ts')).toBe('src');
		expect(parentRelOf('')).toBe('');
	});
});

describe('extNameOf', () => {
	it('返回含点扩展名', () => {
		expect(extNameOf('a.ts')).toBe('.ts');
		expect(extNameOf('src/a.tar.gz')).toBe('.gz');
	});

	it('无扩展名与 dotfile 返回空串', () => {
		expect(extNameOf('README')).toBe('');
		expect(extNameOf('.gitignore')).toBe('');
	});
});
