/**
 * webSearchDetails 解析与格式化纯函数测试：真实字段读取、缺字段隐藏、空来源与工具名判定。
 */
import { isWebSearchToolName, parseWebSearchToolResult } from '../../../../../../agent-chat/src/utils/webSearchDetails';
import {
	formatProviderLabel,
	formatSourceAge,
	formatSourceDomain,
	formatSourceMeta,
	formatSourceTitle,
	usageFields,
} from '../../../../../../agent-chat/src/utils/webSearchFormat';

describe('parseWebSearchToolResult', () => {
	/** details 信封：读取 provider/model/sources/usage */
	it('解析 details.response 信封中的真实字段', () => {
		const text = JSON.stringify({
			content: [{ type: 'text', text: '摘要' }],
			details: {
				response: {
					provider: 'tavily',
					model: 'tavily-pro',
					authMode: 'api_key',
					answer: '答案',
					sources: [
						{
							title: 'Example',
							url: 'https://www.example.com/a',
							snippet: '片段',
							ageSeconds: 7200,
						},
					],
					usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30, searchRequests: 1 },
				},
			},
		});
		const details = parseWebSearchToolResult(text);
		expect(details).not.toBeNull();
		expect(details?.provider).toBe('tavily');
		expect(details?.model).toBe('tavily-pro');
		expect(details?.authMode).toBe('api_key');
		expect(details?.answer).toBe('答案');
		expect(details?.sources).toEqual([
			{
				title: 'Example',
				url: 'https://www.example.com/a',
				snippet: '片段',
				ageSeconds: 7200,
			},
		]);
		expect(details?.usage).toEqual({
			inputTokens: 10,
			outputTokens: 20,
			totalTokens: 30,
			searchRequests: 1,
		});
	});

	/** 直接响应对象：兼容内置工具的 results 字段 */
	it('解析直接响应对象的 provider 与 results', () => {
		const text = JSON.stringify({
			provider: 'zhipu',
			results: [{ title: 'Title', url: 'https://foo.com', content: '正文' }],
		});
		const details = parseWebSearchToolResult(text);
		expect(details?.provider).toBe('zhipu');
		expect(details?.sources).toEqual([
			{ title: 'Title', url: 'https://foo.com', snippet: '正文' },
		]);
	});

	/** 缺字段隐藏：无 provider/model/usage 时不产出对应键 */
	it('缺失字段不产出，仅保留来源', () => {
		const text = JSON.stringify({ results: [{ title: 'Only', url: 'https://bar.com' }] });
		const details = parseWebSearchToolResult(text);
		expect(details?.provider).toBeUndefined();
		expect(details?.model).toBeUndefined();
		expect(details?.usage).toBeUndefined();
		expect(details?.sources).toHaveLength(1);
	});

	/** 空来源明确为空数组 */
	it('空来源解析为空数组', () => {
		const details = parseWebSearchToolResult(
			JSON.stringify({ provider: 'exa', sources: [] }),
		);
		expect(details?.provider).toBe('exa');
		expect(details?.sources).toEqual([]);
	});

	/** 纯文本与无关 JSON 无法解析 */
	it('纯文本或无相关字段的 JSON 返回 null', () => {
		expect(parseWebSearchToolResult('No search results found')).toBeNull();
		expect(parseWebSearchToolResult(JSON.stringify({ foo: 'bar' }))).toBeNull();
		expect(parseWebSearchToolResult(undefined)).toBeNull();
	});
});

describe('webSearch 格式化', () => {
	/** 工具名变体 */
	it('识别网页搜索工具名变体', () => {
		for (const name of ['web__search', 'web_search', 'webSearch', 'WebSearch', 'websearch']) {
			expect(isWebSearchToolName(name)).toBe(true);
		}
		expect(isWebSearchToolName('web__fetch')).toBe(false);
	});

	/** 提供方首字母大写 */
	it('提供方展示名首字母大写', () => {
		expect(formatProviderLabel('tavily')).toBe('Tavily');
		expect(formatProviderLabel(undefined)).toBeUndefined();
	});

	/** 域名与时间拼接 */
	it('域名去 www 并与年龄拼接', () => {
		expect(formatSourceDomain('https://www.example.com/a')).toBe('example.com');
		expect(formatSourceDomain('not a url')).toBe('');
		expect(formatSourceAge(30)).toBeUndefined();
		expect(formatSourceAge(90)).toBe('1m');
		expect(formatSourceAge(7200)).toBe('2h');
		expect(formatSourceMeta({ url: 'https://www.example.com/a', ageSeconds: 7200 })).toBe(
			'example.com · 2h',
		);
	});

	/** 标题回落链接 */
	it('标题优先真实标题，其次链接', () => {
		expect(formatSourceTitle({ title: 'T', url: 'https://a.com' })).toBe('T');
		expect(formatSourceTitle({ url: 'https://a.com' })).toBe('https://a.com');
	});

	/** 用量字段有序输出 */
	it('用量字段按输入/输出/合计/搜索有序输出', () => {
		expect(usageFields({ inputTokens: 1, totalTokens: 3, searchRequests: 2 })).toEqual([
			{ field: 'input', value: 1 },
			{ field: 'total', value: 3 },
			{ field: 'search', value: 2 },
		]);
		expect(usageFields(undefined)).toEqual([]);
	});
});
