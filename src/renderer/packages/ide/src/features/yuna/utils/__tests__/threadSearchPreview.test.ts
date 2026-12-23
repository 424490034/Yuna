// info 会话历史搜索片段纯函数测试：分词、命中高亮、特殊字符安全、回退与空查询

import {
	buildThreadRowSearchPreview,
	buildThreadSearchPreview,
	buildThreadSearchSegments,
	tokenizeThreadSearchQuery,
} from '../../../../../../agent-chat/src/utils/threadSearchPreview';

describe('tokenizeThreadSearchQuery', () => {
	it('按空白分词并忽略空项', () => {
		expect(tokenizeThreadSearchQuery('  foo   bar\tbaz ')).toEqual(['foo', 'bar', 'baz']);
	});

	it('大小写不敏感去重且长词优先', () => {
		expect(tokenizeThreadSearchQuery('abc ABC ab')).toEqual(['abc', 'ab']);
	});
});

describe('buildThreadSearchSegments', () => {
	it('把多个查询词分别标记为命中', () => {
		const segments = buildThreadSearchSegments('alpha beta gamma', 'alpha gamma');
		expect(segments).toEqual([
			{ start: 0, text: 'alpha', match: true },
			{ start: 5, text: ' beta ', match: false },
			{ start: 11, text: 'gamma', match: true },
		]);
	});

	it('大小写不敏感命中', () => {
		const segments = buildThreadSearchSegments('Hello World', 'hello');
		expect(segments[0]).toEqual({ start: 0, text: 'Hello', match: true });
	});

	it('把正则与 HTML 特殊字符当字面量处理', () => {
		const segments = buildThreadSearchSegments('<b>a.*b</b>', '.*');
		expect(segments.some((segment) => segment.match && segment.text === '.*')).toBe(true);
		expect(buildThreadSearchSegments('axb', '.*').some((segment) => segment.match)).toBe(false);
		expect(() => buildThreadSearchSegments('a+b(c)[d]', '+?[]()')).not.toThrow();
	});

	it('空查询时原样返回整段未命中文本', () => {
		expect(buildThreadSearchSegments('plain text', '   ')).toEqual([
			{ start: 0, text: 'plain text', match: false },
		]);
	});
});

describe('buildThreadSearchPreview', () => {
	it('正文命中片段优先展示并高亮', () => {
		const preview = buildThreadSearchPreview({
			query: 'needle',
			snippet: 'found a needle in the haystack',
			subtitle: 'other',
			title: 'chat',
		});
		expect(preview?.kind).toBe('snippet');
		expect(preview?.hasMatch).toBe(true);
		expect(preview?.segments.some((segment) => segment.match && segment.text === 'needle')).toBe(true);
	});

	it('无片段时标题命中回退为标题', () => {
		const preview = buildThreadSearchPreview({
			query: 'refactor',
			snippet: '',
			subtitle: 'last message',
			title: 'Refactor plan',
		});
		expect(preview?.kind).toBe('title');
		expect(preview?.text).toBe('Refactor plan');
		expect(preview?.hasMatch).toBe(true);
	});

	it('无片段且标题未命中时回退首条摘要', () => {
		const preview = buildThreadSearchPreview({
			query: 'target',
			snippet: null,
			subtitle: 'first message about target',
			title: 'chat title',
		});
		expect(preview?.kind).toBe('subtitle');
		expect(preview?.hasMatch).toBe(true);
	});

	it('片段与首条均为空时回退标题且不产生空白文本', () => {
		const preview = buildThreadSearchPreview({
			query: 'anything',
			snippet: '   ',
			subtitle: '\n\t ',
			title: 'Only title',
		});
		expect(preview?.kind).toBe('titleFallback');
		expect(preview?.text).toBe('Only title');
	});

	it('空查询不显示片段', () => {
		expect(buildThreadSearchPreview({ query: '   ', snippet: 'x', title: 'y' })).toBeNull();
	});

	it('全部候选为空时不返回预览，避免空白行', () => {
		expect(buildThreadSearchPreview({ query: 'q', snippet: '', subtitle: '', title: '' })).toBeNull();
	});

	it('命中片段中的换行与连续空白归一为单空格', () => {
		const preview = buildThreadSearchPreview({
			query: 'hit',
			snippet: 'line one\n\n  hit   here',
			title: 'chat',
		});
		expect(preview?.text).toBe('line one hit here');
		expect(preview?.segments.some((segment) => segment.match && segment.text === 'hit')).toBe(true);
	});
});

describe('buildThreadRowSearchPreview', () => {
	it('优先使用会话行的正文命中片段', () => {
		const preview = buildThreadRowSearchPreview('bug', {
			title: 'chat',
			subtitleFallback: 'first message',
			searchSnippet: 'fix the bug now',
		});
		expect(preview?.kind).toBe('snippet');
		expect(preview?.text).toBe('fix the bug now');
	});

	it('空查询返回 null 以保持列表原渲染', () => {
		expect(buildThreadRowSearchPreview('  ', { title: 'chat' })).toBeNull();
	});
});
