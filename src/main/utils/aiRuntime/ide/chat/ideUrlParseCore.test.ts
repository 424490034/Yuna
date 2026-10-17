import { extractUriScheme, parseInternalUrl } from './ideUrlParseCore';

describe('内部 URL 解析', () => {
	it('标准 scheme + host（host 含冒号不被当端口）', () => {
		const url = parseInternalUrl('skill://plugin:name/SUB.md');
		expect(url.protocol).toBe('skill:');
		expect(url.rawHost).toBe('plugin:name');
		expect(url.rawPathname).toBe('/SUB.md');
	});

	it('rawHref 保留原始字节（未规范化）', () => {
		const url = parseInternalUrl('mcp://catalog://root/x');
		expect(url.rawHref).toBe('mcp://catalog://root/x');
	});

	it('rawPathname 保留 .. 与 //（ssh 语义）', () => {
		const url = parseInternalUrl('local://a/../b//c');
		// info a 归属 host 段；pathname 保留规范化前的 .. 与 //
		expect(url.rawHost).toBe('a');
		expect(url.rawPathname).toBe('/../b//c');
	});

	it('opaque URI 识别（urn:）', () => {
		expect(extractUriScheme('urn:example:tool')).toBe('urn');
	});

	it('Windows 盘符不误判为 scheme', () => {
		expect(extractUriScheme('C:\\repo\\file.ts')).toBeUndefined();
	});

	it('行选择器不误判（file.ts:12 / file.ts:raw:1-20）', () => {
		expect(extractUriScheme('src/app.ts:12')).toBeUndefined();
		expect(extractUriScheme('README:raw:1-20')).toBeUndefined();
	});

	it('query/hash 切分', () => {
		const url = parseInternalUrl('history://abc?x=1#frag');
		expect(url.searchParams.get('x')).toBe('1');
		expect(url.hash).toBe('#frag');
	});
});
