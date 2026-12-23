import { buildTextReplacer, validateRegex } from '../../../../../../agent-chat/src/utils/contentReplaceUtils';

describe('buildTextReplacer', () => {
	it('文本模式：区分大小写全量替换并计数', () => {
		const replacer = buildTextReplacer({ query: 'foo', replacement: 'bar', matchCase: true });
		const r = replacer('foo Foo foo');
		expect(r.count).toBe(2);
		expect(r.text).toBe('bar Foo bar');
	});

	it('文本模式：不区分大小写折叠替换保留其余部分', () => {
		const replacer = buildTextReplacer({ query: 'foo', replacement: 'x', matchCase: false });
		const r = replacer('Foo bar FOO');
		expect(r.count).toBe(2);
		expect(r.text).toBe('x bar x');
	});

	it('正则模式：$1 组引用生效', () => {
		const replacer = buildTextReplacer({ query: '(\\w+)@(\\w+)', replacement: '$2/$1', isRegex: true, matchCase: true });
		const r = replacer('user@host');
		expect(r.count).toBe(1);
		expect(r.text).toBe('host/user');
	});

	it('整词模式：子串不命中', () => {
		const replacer = buildTextReplacer({ query: 'cat', replacement: 'dog', wholeWord: true, matchCase: true });
		const r = replacer('cat category catalog');
		expect(r.count).toBe(1);
		expect(r.text).toBe('dog category catalog');
	});

	it('preserveCase：按原匹配形态套用替换文本', () => {
		const replacer = buildTextReplacer({ query: 'foo', replacement: 'bar', matchCase: false, preserveCase: true });
		const r = replacer('Foo FOO foo');
		expect(r.count).toBe(3);
		expect(r.text).toBe('Bar BAR bar');
	});

	it('preserveCase：非命中形态原样替换', () => {
		const replacer = buildTextReplacer({ query: 'foo', replacement: 'bar', matchCase: false, preserveCase: true });
		const r = replacer('foo fOo');
		expect(r.text).toBe('bar bar');
	});

	it('空查询恒等返回', () => {
		const replacer = buildTextReplacer({ query: '', replacement: 'x', matchCase: true });
		const r = replacer('abc');
		expect(r.count).toBe(0);
		expect(r.text).toBe('abc');
	});

	it('无命中恒等返回', () => {
		const replacer = buildTextReplacer({ query: 'zzz', replacement: 'x', matchCase: true });
		const r = replacer('abc');
		expect(r.count).toBe(0);
		expect(r.text).toBe('abc');
	});
});

describe('validateRegex', () => {
	it('合法正则返回 null', () => {
		expect(validateRegex('a(b)?c', true)).toBeNull();
	});

	it('非法正则返回错误信息', () => {
		expect(validateRegex('a(b', true)).not.toBeNull();
	});
});
