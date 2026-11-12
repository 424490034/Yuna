/**
 * lspFormatOptions 单测：缩进探测与 editorconfig 段落匹配。
 */
import { detectIndentFromContent, parseEditorConfig } from '../lspFormatOptions';

describe('detectIndentFromContent', () => {
	it('制表符缩进判为 tab', () => {
		expect(detectIndentFromContent('function a() {\n\treturn 1;\n}\n')).toEqual({
			tabSize: 4,
			insertSpaces: false,
		});
	});

	it('空格缩进取最小公约数', () => {
		expect(detectIndentFromContent('a\n  b\n    c\n')).toEqual({ tabSize: 2, insertSpaces: true });
	});

	it('无缩进内容返回 null', () => {
		expect(detectIndentFromContent('const a = 1;\n')).toBeNull();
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
});
