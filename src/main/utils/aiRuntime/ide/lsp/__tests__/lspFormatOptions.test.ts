/**
 * lspFormatOptions 单测：缩进探测、优先级合并与 editorconfig 段落匹配。
 */
import {
	detectIndentFromContent,
	mergeFormattingOptions,
	parseEditorConfig,
} from '../lspFormatOptions';

describe('detectIndentFromContent', () => {
	it('空文件与纯空白内容不产生缩进判断', () => {
		expect(detectIndentFromContent('')).toEqual({});
		expect(detectIndentFromContent(' \n\t\n\r\n')).toEqual({});
	});

	it('制表符缩进判为 tab 且不臆测显示宽度', () => {
		expect(detectIndentFromContent('function a() {\n\treturn 1;\n}\n')).toEqual({
			insertSpaces: false,
		});
	});

	it('空格缩进取相邻行出现最多的缩进增量', () => {
		expect(detectIndentFromContent('a\n  b\n    c\n')).toEqual({ tabSize: 2, insertSpaces: true });
		expect(detectIndentFromContent('a\n    b\n        c\n')).toEqual({ tabSize: 4, insertSpaces: true });
	});

	it('单行 1 空格缩进不会把 2 空格步长拉低', () => {
		const src = ['function f() {', '  const x = 1;', ' y;', '  if (x) {', '    return x;', '  }', '}'].join('\n');
		expect(detectIndentFromContent(src)).toEqual({ tabSize: 2, insertSpaces: true });
	});

	it('跳过块注释续行，JSDoc 不干扰空格步长', () => {
		const src = [
			'/**',
			' * Probe helper.',
			' * @param {string} a input',
			' */',
			'function probe(a) {',
			'  if (a) {',
			'    for (const x of a) {',
			'      console.log(x);',
			'    }',
			'  }',
			'  return a;',
			'}',
		].join('\n');
		expect(detectIndentFromContent(src)).toEqual({ tabSize: 2, insertSpaces: true });
	});

	it('以顶层块注释开头的 tab 文件仍判为 tab', () => {
		const src = ['/**', ' * Doc.', ' */', 'function f() {', '\treturn 1;', '}'].join('\n');
		expect(detectIndentFromContent(src)).toEqual({ insertSpaces: false });
	});

	it('忽略模板字符串与续行排版的一次性奇数宽度', () => {
		const src = [
			'function f() {',
			'  const s = `',
			' one-space template body',
			'`;',
			'  const v = call(first,',
			'                 second);',
			'  if (s) {',
			'    return v;',
			'  }',
			'}',
		].join('\n');
		expect(detectIndentFromContent(src)).toEqual({ tabSize: 2, insertSpaces: true });
	});

	it('无相邻缩进增量时取最小空格宽度，忽略单空格噪声', () => {
		expect(detectIndentFromContent('a\n    b\n    c\n')).toEqual({ tabSize: 4, insertSpaces: true });
		expect(detectIndentFromContent('a\n    b\n c\n')).toEqual({ tabSize: 4, insertSpaces: true });
	});

	it('CRLF 行尾与 LF 结果一致', () => {
		expect(detectIndentFromContent('a\r\n  b\r\n    c\r\n')).toEqual({ tabSize: 2, insertSpaces: true });
		expect(detectIndentFromContent('a\r\n\tb\r\n')).toEqual({ insertSpaces: false });
	});

	it('混合缩进以首个有效缩进行定风格，歧义行不反转', () => {
		expect(detectIndentFromContent('a\n\tb\n\t  c\n')).toEqual({ insertSpaces: false });
		expect(detectIndentFromContent('a\n  b\n\tc\n')).toEqual({ tabSize: 2, insertSpaces: true });
	});
});

describe('mergeFormattingOptions', () => {
	it('editorconfig 优先于内容侦测', () => {
		const options = mergeFormattingOptions({
			config: { indentStyle: 'tab' },
			detected: { tabSize: 2, insertSpaces: true },
		});
		expect(options).toEqual({ tabSize: 2, insertSpaces: false });
	});

	it('editorconfig 缩进宽度优先于内容侦测', () => {
		const options = mergeFormattingOptions({
			config: { indentStyle: 'space', indentSize: 4 },
			detected: { tabSize: 2, insertSpaces: true },
		});
		expect(options).toEqual({ tabSize: 4, insertSpaces: true });
	});

	it('无 editorconfig 时采用内容侦测结果', () => {
		const options = mergeFormattingOptions({
			config: null,
			detected: { tabSize: 2, insertSpaces: true },
		});
		expect(options).toEqual({ tabSize: 2, insertSpaces: true });
	});

	it('无任何信号时回退两空格；tab 风格回退显示宽度 4', () => {
		expect(mergeFormattingOptions({ config: null, detected: {} })).toEqual({ tabSize: 2, insertSpaces: true });
		expect(mergeFormattingOptions({ config: null, detected: { insertSpaces: false } })).toEqual({
			tabSize: 4,
			insertSpaces: false,
		});
	});

	it('制表符风格使用 tab_width 作为显示宽度', () => {
		const options = mergeFormattingOptions({
			config: { indentStyle: 'tab', tabWidth: 2 },
			detected: {},
		});
		expect(options).toEqual({ tabSize: 2, insertSpaces: false });
	});

	it('制表符风格可继承缩进宽度作为显示宽度', () => {
		const options = mergeFormattingOptions({
			config: { indentStyle: 'tab', indentSize: 2 },
			detected: {},
		});
		expect(options).toEqual({ tabSize: 2, insertSpaces: false });
	});
});

describe('parseEditorConfig', () => {
	it('通配段命中扩展名并读取缩进配置', () => {
		const text = ['root = true', '', '[*]', 'indent_style = space', 'indent_size = 2', '', '[*.py]', 'indent_size = 4'].join('\n');
		expect(parseEditorConfig(text, 'src/main.py')).toEqual({ indentStyle: 'space', indentSize: 4 });
		expect(parseEditorConfig(text, 'src/main.ts')).toEqual({ indentStyle: 'space', indentSize: 2 });
	});

	it('花括号段落与制表符风格', () => {
		const text = ['[*.{ts,tsx}]', 'indent_style = tab', ''].join('\n');
		expect(parseEditorConfig(text, 'src/app.tsx')).toEqual({ indentStyle: 'tab' });
		expect(parseEditorConfig(text, 'src/app.js')).toEqual({});
	});

	it('非法缩进宽度不采纳', () => {
		const text = ['[*]', 'indent_size = 0', ''].join('\n');
		expect(parseEditorConfig(text, 'a.ts')).toEqual({});
	});

	it('读取 tab_width 作为制表符显示宽度', () => {
		const text = ['[*]', 'indent_style = tab', 'tab_width = 2', ''].join('\n');
		expect(parseEditorConfig(text, 'a.ts')).toEqual({ indentStyle: 'tab', tabWidth: 2 });
	});
});
