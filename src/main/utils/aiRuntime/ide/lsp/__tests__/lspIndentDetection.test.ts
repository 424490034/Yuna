/**
 * lspIndentDetection 单测：步长增量、续行容忍与并列取值。
 */
import { detectIndentFromContent } from '../lspIndentDetection';

describe('detectIndentFromContent 步长回归', () => {
	it('首个缩进行为深缩进续行时不采用其绝对宽度', () => {
		const src = `foo(bar,\n${' '.repeat(17)}baz);`;
		expect(detectIndentFromContent(src)).toEqual({ insertSpaces: true });
	});

	it('首行深缩进不覆盖后续 4 空格步长', () => {
		expect(detectIndentFromContent('        a\n    b\n    c')).toEqual({ tabSize: 4, insertSpaces: true });
	});

	it('首行 1 空格续行不会把 2 空格步长拉低', () => {
		expect(detectIndentFromContent('a\n y;\n  b\n    c')).toEqual({ tabSize: 2, insertSpaces: true });
	});

	it('增量次数并列时取较小值', () => {
		expect(detectIndentFromContent('a\n  b\n    c\n        d')).toEqual({ tabSize: 2, insertSpaces: true });
	});

	it('超出上限的深缩进增量被忽略', () => {
		expect(detectIndentFromContent('a\n            b\n                          c')).toEqual({ insertSpaces: true });
	});

	it('字符串与模板内的注释符号不触发块注释跳过', () => {
		const src = ['const a = "/*";', 'const b = `/*`;', '  if (a) {', '    return b;', '  }'].join('\n');
		expect(detectIndentFromContent(src)).toEqual({ tabSize: 2, insertSpaces: true });
	});

	it('首个缩进行为续行排版时仍按多数行判定风格', () => {
		expect(detectIndentFromContent('a\n  b\n\tc\n\td\n')).toEqual({ insertSpaces: false });
	});
});
