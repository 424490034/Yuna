/**
 * breadcrumbReveal 单测：文件/符号链 on/off/last 投影（官方默认语义）。
 */
import { projectBreadcrumbElements } from '../breadcrumbReveal';
import { splitBreadcrumbSegments } from '../breadcrumbSymbols';
import type { BreadcrumbSymbol } from '../breadcrumbSymbols';

/** 构造符号条目（kind 缺省 function） */
function sym(name: string, line: number, container?: string): BreadcrumbSymbol {
	return { name, line, kind: 'function', ...(container ? { container } : {}) };
}

describe('projectBreadcrumbElements filePath 三态', () => {
	const segments = splitBreadcrumbSegments('src/renderer/app.tsx');

	it('on 显示全部路径段', () => {
		const r = projectBreadcrumbElements({
			segments,
			symbolChain: [],
			filePathMode: 'on',
			symbolPathMode: 'off',
		});
		expect(r.fileSegments.map((s) => s.name)).toEqual(['src', 'renderer', 'app.tsx']);
		expect(r.symbolSegments).toEqual([]);
	});

	it('last 仅显示文件段', () => {
		const r = projectBreadcrumbElements({
			segments,
			symbolChain: [],
			filePathMode: 'last',
			symbolPathMode: 'off',
		});
		expect(r.fileSegments.map((s) => s.name)).toEqual(['app.tsx']);
	});

	it('off 无路径段', () => {
		const r = projectBreadcrumbElements({
			segments,
			symbolChain: [],
			filePathMode: 'off',
			symbolPathMode: 'off',
		});
		expect(r.fileSegments).toEqual([]);
	});
});

describe('projectBreadcrumbElements symbolPath 三态', () => {
	const segments = splitBreadcrumbSegments('a.ts');
	const chain = [sym('Cls', 1), sym('method', 5, 'Cls'), sym('inner', 9, 'method')];

	it('on 显示整条符号链（外层在前）', () => {
		const r = projectBreadcrumbElements({
			segments,
			symbolChain: chain,
			filePathMode: 'on',
			symbolPathMode: 'on',
		});
		expect(r.symbolSegments.map((s) => s.name)).toEqual(['Cls', 'method', 'inner']);
	});

	it('last 仅显示最深符号', () => {
		const r = projectBreadcrumbElements({
			segments,
			symbolChain: chain,
			filePathMode: 'on',
			symbolPathMode: 'last',
		});
		expect(r.symbolSegments.map((s) => s.name)).toEqual(['inner']);
	});

	it('off 无符号段（路径段不受影响）', () => {
		const r = projectBreadcrumbElements({
			segments,
			symbolChain: chain,
			filePathMode: 'last',
			symbolPathMode: 'off',
		});
		expect(r.symbolSegments).toEqual([]);
		expect(r.fileSegments.length).toBe(1);
	});

	it('符号链为空时任何模式都无符号段', () => {
		const r = projectBreadcrumbElements({
			segments,
			symbolChain: [],
			filePathMode: 'on',
			symbolPathMode: 'on',
		});
		expect(r.symbolSegments).toEqual([]);
	});
});

describe('projectBreadcrumbElements 组合语义', () => {
	it('文件段在前符号段在后（官方 getElements 顺序）', () => {
		const segments = splitBreadcrumbSegments('src/app.ts');
		const r = projectBreadcrumbElements({
			segments,
			symbolChain: [sym('main', 1)],
			filePathMode: 'on',
			symbolPathMode: 'on',
		});
		expect(r.fileSegments[0].name).toBe('src');
		expect(r.symbolSegments[0].name).toBe('main');
	});

	it('非法模式回落 on（脏数据防御）', () => {
		const r = projectBreadcrumbElements({
			segments: splitBreadcrumbSegments('a.ts'),
			symbolChain: [sym('x', 1)],
			// 故意传非法值模拟脏配置
			filePathMode: 'bogus' as 'on',
			symbolPathMode: 'bogus' as 'on',
		});
		expect(r.fileSegments.length).toBe(1);
		expect(r.symbolSegments.length).toBe(1);
	});
});
