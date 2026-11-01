/**
 * mcp:// 协议 handler：MCP server 资源读取 + 路由未注册 scheme 的兜底。
 *
 * URL 形态：
 * - mcp://<resource-uri>：包装形态（如 mcp://notes://x）
 * - 资源原生 URI（scheme 无 handler 注册时兜底，如 custom://item）
 *
 * 资源目录经 McpResourceProvider 注入（yuna 对接 McpClientRuntime/
 * resolveAssistantMcpTools 的等价缝），保持本模块零静态重依赖。
 */
import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
} from './ideUrlRouterTypes';
import { MCP_PROMPT_DOC } from './ideUrlPromptDocs';

/** MCP 资源读取选项 */
export interface McpResourceReadOptions {
	/** 仅匹配已广告的具体资源 URI，绝不匹配 URI 模板 */
	exact?: boolean;
	/** 无已连 server 广播该 URI 时等待挂起连接的最长毫秒；缺省等到位为止 */
	waitMs?: number;
	/** 中止信号 */
	signal?: AbortSignal;
}

/** MCP server 资源目录（一条 server 的广告清单） */
export interface McpServerResourceCatalog {
	/** 具体资源清单 */
	resources: Array<{ uri: string }>;
	/** URI 模板清单 */
	templates: Array<{ uriTemplate: string }>;
}

/**
 * MCP 资源提供方缝（yuna 运行时适配器实现；测试注入 mock）。
 */
export interface McpResourceProvider {
	/** 已连接 server 名列表 */
	getConnectedServers(): string[];
	/** 单 server 资源目录；未加载时 undefined */
	getServerResources(name: string): McpServerResourceCatalog | undefined;
	/** 读单 server 指定 URI 资源；无内容时 undefined */
	readServerResource(
		name: string,
		uri: string,
		options?: { signal?: AbortSignal },
	): Promise<{ contents: Array<{ text?: string | null; blob?: string; mimeType?: string }> } | undefined>;
	/** 等待挂起连接就绪（延迟启动窗口） */
	waitForPendingConnections?(): Promise<void>;
	/** 请求加载单 server 目录（已连未加载场景） */
	ensureServerResources?(name: string): Promise<void>;
}

/** MCP 资源读取器签名（skill:// 兜底复用） */
export type McpResourceReader = (
	url: InternalUrl,
	options?: McpResourceReadOptions,
) => Promise<InternalResource | undefined>;

/** 进程级提供方（装配侧注入；未注入时 handler 诚实报错） */
let resourceProvider: McpResourceProvider | undefined;

/**
 * 注入 MCP 资源提供方（装配侧调用；yuna 运行时适配）。
 * @param provider 提供方实现
 */
export function setMcpResourceProvider(provider: McpResourceProvider | undefined): void {
	resourceProvider = provider;
}

/**
 * 读取当前提供方（未注入时 undefined）。
 * @returns 提供方
 */
export function getMcpResourceProvider(): McpResourceProvider | undefined {
	return resourceProvider;
}

/** 正则元字符转义 */
function escapeRegex(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * URI 模板匹配评分：字面字符数与表达式数。
 * @param uri 待匹配 URI
 * @param uriTemplate 模板串
 * @returns 评分；不匹配 undefined
 */
function getUriTemplateMatchScore(
	uri: string,
	uriTemplate: string,
): { literalChars: number; expressionCount: number } | undefined {
	const expressionPattern = /\{[^}]+\}/g;
	const literalSegments = uriTemplate.split(expressionPattern);
	const expressionCount = (uriTemplate.match(expressionPattern) ?? []).length;
	const pattern = literalSegments.map(escapeRegex).join('(.*?)');
	const regex = new RegExp(`^${pattern}$`);
	if (!regex.test(uri)) return undefined;
	const literalChars = literalSegments.reduce((total, segment) => total + segment.length, 0);
	return { literalChars, expressionCount };
}

/**
 * 提取 URL 对应的 MCP 资源 URI。
 * 非 mcp scheme：服务端原生 URI（层级或不透明）——rawHref 逐字节保留，
 * resolveTargetServer 按字符串全等匹配（catalog://root/ 尾斜杠必须保留）。
 * mcp 包装形态：重组被包装 URI，省略 URL 解析给 host-only 形态补的尾斜杠。
 * @param url 已解析 URL
 * @returns 资源 URI
 */
function extractResourceUri(url: InternalUrl): string {
	const scheme = url.protocol.replace(/:$/, '').toLowerCase();
	if (scheme !== 'mcp') {
		return url.rawHref ?? url.href;
	}
	const host = url.rawHost || url.hostname;
	const rawPathname = url.rawPathname ?? url.pathname;
	const hasPath = rawPathname && rawPathname !== '/';
	const uri = `${host}${hasPath ? rawPathname : ''}${url.search}${url.hash}`.trim();
	if (!uri) {
		throw new Error('mcp:// URL requires a resource URI: mcp://<resource-uri>');
	}
	return uri;
}

/**
 * 定位广播该 URI 的 server：精确命中优先；模板匹配按
 * 「字面字符多 > 表达式少 > server 序 > 模板序」打分取最优。
 * @param provider 资源提供方
 * @param uri 资源 URI
 * @param exact 是否仅精确匹配
 * @returns server 名；未命中 undefined
 */
function resolveTargetServer(provider: McpResourceProvider, uri: string, exact: boolean): string | undefined {
	const servers = provider.getConnectedServers();
	// info 精确命中：任一已连 server 广播该具体 URI
	for (const name of servers) {
		const serverResources = provider.getServerResources(name);
		if (serverResources?.resources.some((resource) => resource.uri === uri)) {
			return name;
		}
	}
	if (exact) return undefined;

	let bestTemplateMatch:
		| {
				serverName: string;
				literalChars: number;
				expressionCount: number;
				serverIndex: number;
				templateIndex: number;
		  }
		| undefined;

	for (const [serverIndex, name] of servers.entries()) {
		const serverResources = provider.getServerResources(name);
		if (!serverResources) continue;
		for (const [templateIndex, template] of serverResources.templates.entries()) {
			const match = getUriTemplateMatchScore(uri, template.uriTemplate);
			if (!match) continue;
			// info 评分规则：字面多者优先；同字面取表达式少；再同取注册序
			const isBetterMatch =
				!bestTemplateMatch ||
				match.literalChars > bestTemplateMatch.literalChars ||
				(match.literalChars === bestTemplateMatch.literalChars &&
					(match.expressionCount < bestTemplateMatch.expressionCount ||
						(match.expressionCount === bestTemplateMatch.expressionCount &&
							(serverIndex < bestTemplateMatch.serverIndex ||
								(serverIndex === bestTemplateMatch.serverIndex &&
									templateIndex < bestTemplateMatch.templateIndex)))));
			if (isBetterMatch) {
				bestTemplateMatch = {
					serverName: name,
					literalChars: match.literalChars,
					expressionCount: match.expressionCount,
					serverIndex,
					templateIndex,
				};
			}
		}
	}

	return bestTemplateMatch?.serverName;
}

/**
 * 格式化全部可用资源（错误提示用）。
 * @param provider 资源提供方
 * @returns 资源清单文本
 */
function formatAvailableResources(provider: McpResourceProvider): string {
	const available = provider
		.getConnectedServers()
		.flatMap((name) => {
			const serverResources = provider.getServerResources(name);
			if (!serverResources) return [];
			const concrete = serverResources.resources.map((resource) => `  ${resource.uri} (${name})`);
			const templates = serverResources.templates.map((template) => `  ${template.uriTemplate} (${name}, template)`);
			return [...concrete, ...templates];
		})
		.join('\n');
	return available || '  (none)';
}

/**
 * 先查已连目录再等挂起连接后复查（延迟启动含超时重连梯）。
 * @param provider 资源提供方
 * @param uri 资源 URI
 * @param exact 是否仅精确匹配
 */
async function settleCatalogs(provider: McpResourceProvider, uri: string, exact: boolean): Promise<void> {
	// info 先加载已连 server 的目录（不因无关挂起连接延迟命中）
	await Promise.allSettled(
		provider.getConnectedServers().map((name) => provider.ensureServerResources?.(name) ?? Promise.resolve()),
	);
	if (resolveTargetServer(provider, uri, exact)) return;
	await provider.waitForPendingConnections?.();
	await Promise.allSettled(
		provider.getConnectedServers().map((name) => provider.ensureServerResources?.(name) ?? Promise.resolve()),
	);
}

/**
 * abort 传播等待：signal 中止即 reject（AbortError），否则透传 promise 结算。
 * settleCatalogs 永不 reject，故唯一需要吞掉的拒绝是超时预算耗尽——
 * abort 不在其中（中止的读取立即向上终止）。
 * @param signal 中止信号
 * @param settling 目录结算 promise（已按需包超时）
 */
async function waitForSettle(signal: AbortSignal | undefined, settling: Promise<void>): Promise<void> {
	if (!signal) {
		await settling;
		return;
	}
	if (signal.aborted) {
		throw new Error('aborted');
	}
	await new Promise<void>((resolve, reject) => {
		const onAbort = (): void => reject(new Error('aborted'));
		signal.addEventListener('abort', onAbort, { once: true });
		settling.then(
			() => {
				signal.removeEventListener('abort', onAbort);
				resolve();
			},
			(error) => {
				signal.removeEventListener('abort', onAbort);
				reject(error);
			},
		);
	});
}

/**
 * 读取 url 指向的 MCP 资源。挂起连接与目录加载就绪后仍无 server 广播时 undefined。
 * 投机调用传 waitMs 封顶等待（timeout:0 的 server 等待永不结束）；
 * abort 即向上终止（settle 等待与资源读取均不吞中止信号）。
 * @param provider 资源提供方
 * @param url 已解析 URL
 * @param options 读取选项
 * @returns 资源；无 server 广播时 undefined
 */
export async function readMcpResource(
	provider: McpResourceProvider,
	url: InternalUrl,
	options?: McpResourceReadOptions,
): Promise<InternalResource | undefined> {
	const { exact = false, waitMs, signal } = options ?? {};
	const uri = extractResourceUri(url);
	let targetServer = resolveTargetServer(provider, uri, exact);
	if (!targetServer) {
		// info 先查已连目录，再等晚到 server 复查；waitMs 封顶预算（超时吞掉，abort 上抛）
		const settling = settleCatalogs(provider, uri, exact);
		const budgeted =
			waitMs === undefined
				? settling
				: Promise.race([settling, new Promise<void>((resolve) => setTimeout(resolve, waitMs))]).catch(() => {});
		await waitForSettle(signal, budgeted);
		targetServer = resolveTargetServer(provider, uri, exact);
	}
	if (!targetServer) return undefined;

	let result: { contents: Array<{ text?: string | null; blob?: string; mimeType?: string }> } | undefined;
	try {
		result = await provider.readServerResource(targetServer, uri, { signal });
	} catch (error) {
		if (signal?.aborted) throw error;
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(`MCP resource read error: ${message}`);
	}

	if (!result) {
		throw new Error(`Server "${targetServer}" returned no content for "${uri}".`);
	}

	// info 文本块拼接；blob 以占位标注（二进制不内联）
	const textParts: string[] = [];
	for (const item of result.contents) {
		if (item.text !== undefined && item.text !== null) {
			textParts.push(item.text);
		} else if (item.blob) {
			textParts.push(`[Binary content: ${item.mimeType ?? 'unknown'}, base64 length ${item.blob.length}]`);
		}
	}

	const content = textParts.length > 0 ? textParts.join('\n---\n') : '(empty resource)';
	return {
		url: url.href,
		content,
		contentType: 'text/plain',
		size: Buffer.byteLength(content, 'utf-8'),
		notes: [`MCP server: ${targetServer}`],
	};
}

/** 无已连 MCP server 广播所请求的资源 URI（类型化未命中：skill:// 兜底据此区分「确认未广播」与传输故障） */
export class McpResourceNotFoundError extends Error {
	constructor(message: string) {
		super(message);
		// info 错误名固定（instanceof 判定 + 日志识别）
		this.name = 'McpResourceNotFoundError';
	}
}

/**
 * mcp:// 协议 handler。
 * 恒广告（system 段先于 MCP 发现构建，无可靠「已有 server」同步信号）。
 */
export class IdeMcpUrlHandler implements ProtocolHandler {
	readonly scheme = 'mcp';
	readonly spec: SchemeSpec = { backing: 'remote', selectors: 'opaque', immutable: true };

	/** 文档面：恒广告（system 段先于 MCP 发现构建，无可靠同步信号） */
	promptDoc(): string | undefined {
		return MCP_PROMPT_DOC;
	}

	/**
	 * 解析 mcp:// 资源（provider 未注入时诚实报错；未命中抛类型化错误并列可用资源）。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		if (!resourceProvider) {
			throw new Error('No MCP provider available. MCP servers may not be configured.');
		}
		const resource = await readMcpResource(resourceProvider, url, { signal: context?.signal });
		if (resource) return resource;
		throw new McpResourceNotFoundError(
			`No MCP server has resource "${extractResourceUri(url)}".\n\nAvailable resources:\n${formatAvailableResources(resourceProvider)}`,
		);
	}
}

/**
 * 构建绑定当前提供方的 MCP 资源读取器（skill:// 未知名兜底用）。
 * @returns 读取器；提供方未注入时 undefined
 */
export function buildMcpResourceReader(): McpResourceReader | undefined {
	if (!resourceProvider) return undefined;
	const provider = resourceProvider;
	return (url, options) => readMcpResource(provider, url, options);
}
