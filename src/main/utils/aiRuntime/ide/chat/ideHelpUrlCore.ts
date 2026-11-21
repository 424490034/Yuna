/**
 * help:// 文档协议：工具参考文档的只读读取入口。
 *
 * help://<tool> 列出该工具的文档主题；help://<tool>/<topic> 读取单个主题。
 * 文档主题由工具声明（docTopics），本协议只做索引与读取，绝不写入。
 * 系统提示与工具描述只保留入口，长文档按需读取，避免上下文膨胀。
 */
import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
	UrlToolSession,
} from './ideUrlRouterTypes';

/** 工具文档主题 URL 前缀 */
export const HELP_URL_PREFIX = 'help://';

/** help:// 解析结果（tool/topic 缺省为 null） */
export interface HelpUrlTarget {
	/** 工具名 */
	tool: string | null;
	/** 主题名 */
	topic: string | null;
}

/**
 * 解析 help://、help://<tool> 与 help://<tool>/<topic>；其余形态返回 null。
 * 主题名按字面解读取，不做 query/fragment 展开。
 * @param input 待解析 URL 串
 * @returns 解析结果；非 help:// 或形态非法时 null
 */
export function parseHelpUrl(input: string): HelpUrlTarget | null {
	const trimmed = input.trim();
	if (!trimmed.toLowerCase().startsWith(HELP_URL_PREFIX)) return null;
	const match = /^(?:([^/?#\s]+)(?:\/([^/?#\s]+))?\/?)?$/.exec(trimmed.slice(HELP_URL_PREFIX.length));
	if (!match) return null;
	return { tool: match[1] ?? null, topic: match[2] ?? null };
}

/** 工具文档主题映射（主题名 → 正文） */
type DocTopics = Record<string, string>;

/**
 * 校验并归一文档主题映射（非对象/非字符串值一律视为无效）。
 * @param value 候选值
 * @returns 合法映射；非映射时 undefined
 */
function asDocTopics(value: unknown): DocTopics | undefined {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
	const topics: DocTopics = {};
	for (const [name, content] of Object.entries(value as Record<string, unknown>)) {
		if (typeof content === 'string') topics[name] = content;
	}
	return topics;
}

/**
 * 从工具集收集各工具声明的文档主题（help:// 会话注入数据源）。
 * @param tools 工具名 → 工具条目
 * @returns 工具名 → 主题映射（仅含有主题的工具）
 */
export function collectToolDocTopics(tools: Readonly<Record<string, unknown>>): Record<string, DocTopics> {
	const collected: Record<string, DocTopics> = {};
	for (const [name, entry] of Object.entries(tools)) {
		const topics = asDocTopics((entry as { docTopics?: unknown } | null)?.docTopics);
		if (topics && Object.keys(topics).length > 0) collected[name] = topics;
	}
	return collected;
}

/** 会话内工具文档主题查询结果（exists 区分「无此工具」与「工具无主题」） */
interface HelpTopicsLookup {
	/** 会话内是否存在该工具 */
	exists: boolean;
	/** 文档主题映射；工具存在但未声明主题时缺省 */
	topics?: DocTopics;
}

/**
 * 从会话解析工具文档主题：显式解析器 → 设备工具表 → 按名工具查询。
 * @param session 工具会话
 * @param name 工具名
 * @returns 查询结果
 */
function lookupHelpTopics(session: UrlToolSession, name: string): HelpTopicsLookup {
	// info 优先消费装配侧注入的解析器（不依赖 xd 设备是否启用）
	if (session.getToolDocTopics) {
		const topics = asDocTopics(session.getToolDocTopics(name));
		if (topics) return { exists: true, topics };
	}
	// info 设备工具表：挂载或顶层激活的工具均可读文档主题
	const state = session.xdevState;
	if (state && state.tools instanceof Map) {
		const active = state.mountedNames?.has(name) === true || state.isActive?.(name) === true;
		if (active || state.tools.has(name)) {
			const tool = state.tools.get(name) as { docTopics?: unknown } | undefined;
			const topics = asDocTopics(tool?.docTopics);
			return topics ? { exists: true, topics } : { exists: true };
		}
	}
	// info 按名工具查询兜底（工具实例直接携带 docTopics 时）
	const tool = session.getToolByName?.(name);
	if (tool) {
		const topics = asDocTopics(tool.docTopics);
		return topics ? { exists: true, topics } : { exists: true };
	}
	return { exists: false };
}

/**
 * help:// 协议 handler：只读，列出/读取工具文档主题。
 * 缺少会话上下文时诚实报错（文档主题是会话工具面的一部分）。
 */
export class IdeHelpUrlHandler implements ProtocolHandler {
	readonly scheme = 'help';

	/** 只读虚拟资源：接受行选择器、不可变、转录卡片折叠为普通文件 */
	readonly spec: SchemeSpec = {
		backing: 'virtual',
		selectors: 'lines',
		immutable: true,
		compactTranscript: true,
	};

	/**
	 * 子路径语法入口（help://read/urls 正文的一行说明）。
	 * @returns 参考行
	 */
	promptReference(): string {
		return `${HELP_URL_PREFIX}<tool> 列出该工具的文档主题；${HELP_URL_PREFIX}<tool>/<topic> 读取单个主题（只读）。`;
	}

	/**
	 * 读路径：help://<tool> 列主题，help://<tool>/<topic> 读正文。
	 * @param url 已解析 URL
	 * @param context 调用方上下文（session 必需）
	 * @returns 文本资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		const session = context?.session;
		if (!session) throw new Error('help:// requires a tool session.');
		const href = url.rawHref ?? url.href;
		const target = parseHelpUrl(href);
		if (!target) {
			throw new Error(`Invalid help:// URL: ${href}. Use help://<tool>/<topic>.`);
		}
		const { tool, topic } = target;
		if (!tool) {
			throw new Error('help:// needs a tool: use help://<tool> or help://<tool>/<topic>.');
		}
		const lookup = lookupHelpTopics(session, tool);
		if (!lookup.exists) {
			throw new Error(`No tool '${tool}' in this session.`);
		}
		if (!lookup.topics) {
			throw new Error(`Tool '${tool}' has no doc topics.`);
		}
		// info 工具入口：每个主题输出一行可再读的 URL
		if (topic === null) {
			const lines = Object.keys(lookup.topics).map((name) => `${HELP_URL_PREFIX}${tool}/${name}`);
			return {
				url: href,
				content: lines.join('\n'),
				contentType: 'text/plain',
				immutable: true,
			};
		}
		const doc = lookup.topics[topic];
		if (doc === undefined) {
			const available = Object.keys(lookup.topics).join(', ');
			throw new Error(`Unknown topic '${topic}' for ${tool}. Available: ${available}.`);
		}
		return {
			url: href,
			content: doc,
			contentType: 'text/markdown',
			immutable: true,
		};
	}
}
