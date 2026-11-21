/**
 * help:// 文档协议：工具/主题索引、主题读取、只读约束与错误处理。
 *
 * help://<tool> 列出该工具的文档主题；help://<tool>/<topic> 读取单个主题。
 * 数据源优先取会话注入的文档主题解析器，其次取会话工具表上的 docTopics。
 */

import { executeInternalUrlRead } from './ideUrlDispatch';
import { HELP_URL_PREFIX, IdeHelpUrlHandler, parseHelpUrl } from './ideHelpUrlCore';
import { parseInternalUrl } from './ideUrlParseCore';
import { IdeUrlRouter } from './ideUrlRouterCore';
import type { InternalUrl, ResolveContext, UrlToolSession } from './ideUrlRouterTypes';

/** 需要读取主题的上下文（会话携带文档主题解析器） */
function readContext(session: UrlToolSession): ResolveContext {
	return { cwd: process.cwd(), session };
}

/** 解析 URL 为 handler 入参 */
function url(input: string): InternalUrl {
	return parseInternalUrl(input);
}

describe('help:// URL 解析', () => {
	it('接受工具、工具+主题与空路径三态', () => {
		expect(parseHelpUrl('help://')).toEqual({ tool: null, topic: null });
		expect(parseHelpUrl('help://read')).toEqual({ tool: 'read', topic: null });
		expect(parseHelpUrl('help://read/sources')).toEqual({ tool: 'read', topic: 'sources' });
		expect(parseHelpUrl('help://read/')).toEqual({ tool: 'read', topic: null });
	});

	it('拒绝多余路径段、query、fragment 与非 help scheme', () => {
		expect(parseHelpUrl('help://read/sources/extra')).toBeNull();
		expect(parseHelpUrl('help://read/sources?x=1')).toBeNull();
		expect(parseHelpUrl('help://read/sources#frag')).toBeNull();
		expect(parseHelpUrl('xd://read/sources')).toBeNull();
	});

	it('导出稳定前缀', () => {
		expect(HELP_URL_PREFIX).toBe('help://');
	});
});

describe('help:// 主题索引与读取', () => {
	const handler = new IdeHelpUrlHandler();

	it('help://<tool> 按主题输出可再读的 URL 清单', async () => {
		const session: UrlToolSession = {
			getToolDocTopics: (name) =>
				name === 'read' ? { sources: '来源正文', urls: '长尾正文' } : undefined,
		};
		const resource = await handler.resolve(url('help://read'), readContext(session));
		expect(resource.content.split('\n')).toEqual(['help://read/sources', 'help://read/urls']);
		expect(resource.contentType).toBe('text/plain');
	});

	it('help://<tool>/<topic> 返回该主题正文', async () => {
		const session: UrlToolSession = {
			getToolDocTopics: () => ({ sources: '来源选择器正文' }),
		};
		const resource = await handler.resolve(url('help://read/sources'), readContext(session));
		expect(resource.content).toBe('来源选择器正文');
		expect(resource.contentType).toBe('text/markdown');
		expect(resource.immutable).toBe(true);
	});

	it('从会话工具表的 docTopics 读取（无显式解析器时）', async () => {
		const session: UrlToolSession = {
			xdevState: {
				tools: new Map([['read', { name: 'read', docTopics: { sources: '工具表正文' } }]]),
				mountedNames: new Set(['read']),
				builtInNames: new Set(['read']),
				isActive: () => true,
			},
		};
		const resource = await handler.resolve(url('help://read/sources'), readContext(session));
		expect(resource.content).toBe('工具表正文');
	});

	it('从 getToolByName 的 docTopics 读取（无解析器与设备表时）', async () => {
		const session: UrlToolSession = {
			getToolByName: (name) =>
				name === 'grep' ? { name: 'grep', docTopics: { refs: 'grep 参考' } } : undefined,
		};
		const resource = await handler.resolve(url('help://grep/refs'), readContext(session));
		expect(resource.content).toBe('grep 参考');
	});

	it('未知主题报错并列出可用主题', async () => {
		const session: UrlToolSession = {
			getToolDocTopics: () => ({ sources: '来源正文', urls: '长尾正文' }),
		};
		await expect(handler.resolve(url('help://read/nope'), readContext(session))).rejects.toThrow(
			/Unknown topic 'nope'.*sources.*urls/,
		);
	});

	it('未知工具报错', async () => {
		const session: UrlToolSession = { getToolDocTopics: () => undefined };
		await expect(handler.resolve(url('help://nope/sources'), readContext(session))).rejects.toThrow(
			/No tool 'nope'/,
		);
	});

	it('工具存在但无主题时给出明确错误', async () => {
		const session: UrlToolSession = {
			getToolByName: (name) => (name === 'write' ? { name: 'write' } : undefined),
		};
		await expect(handler.resolve(url('help://write/sources'), readContext(session))).rejects.toThrow(
			/has no doc topics/,
		);
	});

	it('缺少工具/会话时明确报错', async () => {
		await expect(handler.resolve(url('help://'), readContext({}))).rejects.toThrow(/needs a tool/);
		await expect(handler.resolve(url('help://read'), {})).rejects.toThrow(/requires a tool session/);
	});
});

describe('help:// 只读与读路径集成', () => {
	afterEach(() => {
		IdeUrlRouter.resetForTests();
	});

	it('声明只读：写档位被拒绝，写入抛错', async () => {
		const router = IdeUrlRouter.instance();
		router.register(new IdeHelpUrlHandler());
		expect(router.writeTier('help://read/sources', 'x', undefined)).toEqual({
			tier: 'write',
			policy: 'deny',
			reason: 'help:// URLs are read-only',
		});
		await expect(router.write('help://read/sources', 'x')).rejects.toThrow(/read-only/);
	});

	it('经 read 分流读取主题并支持行选择器', async () => {
		const router = IdeUrlRouter.instance();
		router.register(new IdeHelpUrlHandler());
		const session: UrlToolSession = {
			getToolDocTopics: () => ({ refs: 'alpha\nbravo\ncharlie\ndelta' }),
		};
		const ranged = await executeInternalUrlRead('help://demo/refs:2-3', {
			context: readContext(session),
		});
		expect(ranged).toBe('bravo\ncharlie');
	});

	it('经 read 分流读取未知主题时返回可自修复的错误文本', async () => {
		const router = IdeUrlRouter.instance();
		router.register(new IdeHelpUrlHandler());
		const session: UrlToolSession = {
			getToolDocTopics: () => ({ sources: '正文' }),
		};
		const output = await executeInternalUrlRead('help://read/nope', { context: readContext(session) });
		expect(output).toContain('error:');
		expect(output).toContain('sources');
	});
});
