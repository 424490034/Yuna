/**
 * 围栏代码块 URL 切分测试：
 * 代码块内的 http(s) URL 切成可链接片段；尾部标点与不配对闭合括号不入链接，
 * 换行断开后各视觉片段由渲染层归入同一锚点实现互链。
 */
import { splitCodeTextByUrlParts } from '../../../../../../agent-chat/src/utils/codeBlockLinks';

describe('splitCodeTextByUrlParts', () => {
	it('无 URL 时返回 null', () => {
		expect(splitCodeTextByUrlParts('const a = 1;')).toBeNull();
		expect(splitCodeTextByUrlParts('')).toBeNull();
	});

	it('普通 URL 切分并保留前后文本', () => {
		const parts = splitCodeTextByUrlParts('see https://example.com/a?b=1 end');
		expect(parts).toEqual([
			{ kind: 'text', text: 'see ' },
			{ kind: 'url', url: 'https://example.com/a?b=1', raw: 'https://example.com/a?b=1' },
			{ kind: 'text', text: ' end' },
		]);
	});

	it('尾部标点不入链接', () => {
		const parts = splitCodeTextByUrlParts('curl https://example.com/x.');
		expect(parts).toEqual([
			{ kind: 'text', text: 'curl ' },
			{ kind: 'url', url: 'https://example.com/x', raw: 'https://example.com/x' },
			{ kind: 'text', text: '.' },
		]);
	});

	it('不配对闭合括号不入链接', () => {
		expect(splitCodeTextByUrlParts('urls = [https://a.com/x]')).toEqual([
			{ kind: 'text', text: 'urls = [' },
			{ kind: 'url', url: 'https://a.com/x', raw: 'https://a.com/x' },
			{ kind: 'text', text: ']' },
		]);
		expect(splitCodeTextByUrlParts('{https://a.com/x},')).toEqual([
			{ kind: 'text', text: '{' },
			{ kind: 'url', url: 'https://a.com/x', raw: 'https://a.com/x' },
			{ kind: 'text', text: '},' },
		]);
	});

	it('配对括号保留在链接内', () => {
		const parts = splitCodeTextByUrlParts('https://a.com/w[1]');
		expect(parts).toEqual([
			{ kind: 'url', url: 'https://a.com/w[1]', raw: 'https://a.com/w[1]' },
		]);
		const paren = splitCodeTextByUrlParts('(https://a.com/a(b))');
		expect(paren).toEqual([
			{ kind: 'text', text: '(' },
			{ kind: 'url', url: 'https://a.com/a(b)', raw: 'https://a.com/a(b)' },
			{ kind: 'text', text: ')' },
		]);
	});

	it('前置字母数字的伪 URL 不切分', () => {
		expect(splitCodeTextByUrlParts('abchttps://example.com/x')).toBeNull();
	});

	it('同文本多 URL 依序切分', () => {
		const parts = splitCodeTextByUrlParts('a https://one.dev a https://two.dev b');
		expect(parts).toHaveLength(5);
		const urls = parts?.filter((p) => p.kind === 'url');
		expect(urls).toEqual([
			{ kind: 'url', url: 'https://one.dev', raw: 'https://one.dev' },
			{ kind: 'url', url: 'https://two.dev', raw: 'https://two.dev' },
		]);
	});

	it('非 http(s) 协议不处理', () => {
		expect(splitCodeTextByUrlParts('ftp://example.com/file')).toBeNull();
	});
});
