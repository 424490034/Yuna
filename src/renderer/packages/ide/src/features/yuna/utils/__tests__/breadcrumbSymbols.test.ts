/**
 * breadcrumbSymbols 单测：符号链解析、路径分段、浮层键盘索引移动、符号种类图标映射（TDD 先行）。
 */
import {
	movePickerSelection,
	resolveSymbolChain,
	splitBreadcrumbSegments,
	symbolKindCodicon,
} from '../breadcrumbSymbols';
import type { BreadcrumbSymbol } from '../breadcrumbSymbols';

/** 构造符号条目（kind 缺省 function） */
function sym(name: string, line: number, container?: string): BreadcrumbSymbol {
	return { name, line, kind: 'function', ...(container ? { container } : {}) };
}

describe('resolveSymbolChain 符号链解析', () => {
	it('空符号列表返回空链', () => {
		expect(resolveSymbolChain([], 5)).toEqual([]);
	});

	it('光标在首个符号之前返回空链', () => {
		const symbols = [sym('a', 3)];
		expect(resolveSymbolChain(symbols, 1)).toEqual([]);
	});

	it('光标命中符号行时该符号入链', () => {
		const symbols = [sym('a', 3)];
		expect(resolveSymbolChain(symbols, 3)).toEqual([sym('a', 3)]);
	});

	it('嵌套符号沿 container 向外回溯（外层在前）', () => {
		const symbols = [sym('Cls', 1), sym('method', 5, 'Cls')];
		expect(resolveSymbolChain(symbols, 7)).toEqual([sym('Cls', 1), sym('method', 5, 'Cls')]);
	});

	it('container 名找不到时链止于该符号', () => {
		const symbols = [sym('method', 5, 'Missing')];
		expect(resolveSymbolChain(symbols, 9)).toEqual([sym('method', 5, 'Missing')]);
	});

	it('同名容器取行号最近（重载/同名嵌套场景）', () => {
		const symbols = [
			sym('helper', 2),
			sym('outer', 10),
			sym('inner', 12, 'outer'),
		];
		expect(resolveSymbolChain(symbols, 14)).toEqual([sym('outer', 10), sym('inner', 12, 'outer')]);
	});

	it('container 成环时链有限不死者循环', () => {
		const symbols = [sym('a', 1, 'b'), sym('b', 2, 'a')];
		const chain = resolveSymbolChain(symbols, 5);
		expect(chain.length).toBeLessThanOrEqual(2);
	});

	it('未排序输入按行号归位后解析', () => {
		const symbols = [sym('method', 5, 'Cls'), sym('Cls', 1)];
		expect(resolveSymbolChain(symbols, 7)).toEqual([sym('Cls', 1), sym('method', 5, 'Cls')]);
	});

	it('非法条目（无行号）被过滤不参与解析', () => {
		const symbols = [
			{ name: 'bad', line: Number.NaN, kind: 'function' },
			sym('good', 4),
		];
		expect(resolveSymbolChain(symbols, 6)).toEqual([sym('good', 4)]);
	});
});

describe('splitBreadcrumbSegments 路径分段', () => {
	it('多级路径拆为目录段 + 末段文件', () => {
		const segs = splitBreadcrumbSegments('src/renderer/app.tsx');
		expect(segs).toEqual([
			{ name: 'src', rel: 'src', isFile: false },
			{ name: 'renderer', rel: 'src/renderer', isFile: false },
			{ name: 'app.tsx', rel: 'src/renderer/app.tsx', isFile: true },
		]);
	});

	it('根级单文件为单段且 isFile', () => {
		expect(splitBreadcrumbSegments('README.md')).toEqual([
			{ name: 'README.md', rel: 'README.md', isFile: true },
		]);
	});

	it('反斜杠归一为正斜杠且折叠空段', () => {
		const segs = splitBreadcrumbSegments('src\\//a\\b.ts');
		expect(segs.map((s) => s.name)).toEqual(['src', 'a', 'b.ts']);
	});

	it('空路径返回空数组', () => {
		expect(splitBreadcrumbSegments('')).toEqual([]);
	});
});

describe('movePickerSelection 浮层键盘索引', () => {
	it('ArrowDown 向下且不超过末项', () => {
		expect(movePickerSelection(0, 'ArrowDown', 3)).toBe(1);
		expect(movePickerSelection(2, 'ArrowDown', 3)).toBe(2);
	});

	it('ArrowUp 向上且不低于 0', () => {
		expect(movePickerSelection(2, 'ArrowUp', 3)).toBe(1);
		expect(movePickerSelection(0, 'ArrowUp', 3)).toBe(0);
	});

	it('Home 回首 End 到末', () => {
		expect(movePickerSelection(1, 'Home', 3)).toBe(0);
		expect(movePickerSelection(1, 'End', 3)).toBe(2);
	});

	it('其他键保持原位并钳制越界索引', () => {
		expect(movePickerSelection(1, 'Enter', 3)).toBe(1);
		expect(movePickerSelection(9, 'ArrowLeft', 3)).toBe(2);
	});

	it('空列表恒返回 0', () => {
		expect(movePickerSelection(2, 'ArrowDown', 0)).toBe(0);
	});
});

describe('symbolKindCodicon 符号种类图标映射', () => {
	it('class/interface/type 映射为 class 图标', () => {
		expect(symbolKindCodicon('class')).toBe('symbol-class');
		expect(symbolKindCodicon('interface')).toBe('symbol-class');
		expect(symbolKindCodicon('type')).toBe('symbol-class');
	});

	it('function/method/constructor 映射为 method 图标', () => {
		expect(symbolKindCodicon('function')).toBe('symbol-method');
		expect(symbolKindCodicon('method')).toBe('symbol-method');
		expect(symbolKindCodicon('constructor')).toBe('symbol-method');
	});

	it('variable/property/field 等变量族各自映射', () => {
		expect(symbolKindCodicon('variable')).toBe('symbol-variable');
		expect(symbolKindCodicon('property')).toBe('symbol-property');
		expect(symbolKindCodicon('field')).toBe('symbol-field');
	});

	it('enum 族映射', () => {
		expect(symbolKindCodicon('enum')).toBe('symbol-enum');
		expect(symbolKindCodicon('enumMember')).toBe('symbol-enum-member');
	});

	it('未知种类回落 method 图标（官方未知符号回落语义）', () => {
		expect(symbolKindCodicon('unknown-kind')).toBe('symbol-method');
		expect(symbolKindCodicon('')).toBe('symbol-method');
	});
});
