/**
 * 内部 URL 路由核心：进程级 scheme handler 注册表。
 *
 * 经 instance() 访问单例。handler 无状态：会话态经 ResolveContext/WriteContext
 * 穿透传入。工具侧消费 spec 驱动 API（target/locate/writeTier/readTier 等）
 * 而非按 scheme 名分支；system 段经 describe 列出可用 scheme 文档面。
 * 每个方法均接受 scheme 的单斜杠别名（local:/x）并经 normalize 归一。
 */
import * as path from 'node:path';

import {
	extractUriScheme,
	parseInternalUrl,
} from './ideUrlParseCore';
import type {
	InternalResource,
	InternalUrl,
	InternalWriteResult,
	LocateOptions,
	ProtocolHandler,
	ResolveContext,
	SchemeHost,
	SchemeSpec,
	UrlCompletion,
	UrlRemoteSearchQuery,
	UrlRemoteSearchResult,
	UrlToolSession,
	UrlToolTier,
	WriteContext,
} from './ideUrlRouterTypes';

/** 审批档位排序（read < write < exec），多目标取最大时使用 */
const TIER_RANK: Readonly<Record<UrlToolTier, number>> = {
	read: 0,
	write: 1,
	exec: 2,
};

/**
 * 读选择器行范围片段（`12`、`1-20`、`30+5`、`L10` 等形态）。
 */
const LINE_RANGE_CHUNK_SOURCE = String.raw`L?(\d+)(?:(\.\.|[-+])L?(\d+)?)?`;

/** 行范围列表片段（逗号连接多个行范围） */
const RANGE_LIST_SRC = `${LINE_RANGE_CHUNK_SOURCE}(?:,${LINE_RANGE_CHUNK_SOURCE})*`;

/**
 * 内部 URL 选择器宽松片段：接受合法选择器 + 常见畸形形态（`:-N-M`），
 * 使 read 在派发给协议 handler 前剥掉整个选择器链，错误经统一解析呈现。
 */
const INTERNAL_URL_SELECTOR_PART_RE = new RegExp(
	String.raw`^(?:raw|conflicts|img|${RANGE_LIST_SRC}|-\d+(?:[-+]\d+)?)$`,
	'i',
);

/** 单斜杠别名正则（local:/x → local://x） */
const SINGLE_SLASH_ALIAS_RE = /^([a-z][a-z0-9+.-]*):\/(?!\/)/i;

/**
 * 文件路径前缀粘连 URL 段（`/home/repo/local://x.md`）：分隔符 + scheme://
 * + 非斜杠或结尾（裸 local:// 根）。仅计 `://`（dir/local:/x 可能为真实目录）。
 */
const PREFIXED_URL_SEGMENT_RE = /[\\/]([a-z][a-z0-9+.-]*):\/\/(?=[^/]|$)/gi;

/** 前缀本身是 URL（https://h/local://x）不算文件路径；Windows 盘符（C:）算 */
const URL_PREFIX_RE = /^(?![a-z]:[\\/])[a-z][a-z0-9+.-]*:/i;

/** glob 字符探测 */
const GLOB_CHARS_RE = /[*?[{]/;

/** `?` 开启 key=value 即 URL query（?op=search）；其余 `?` 是 glob */
const QUERY_START_RE = /\?[\w.-]*=/;

/** 变更类工具接受的选择器：不改变寻址字节的整文件展示模式 */
const WHOLE_FILE_SELECTOR_RE = /^(?:raw|conflicts)$/i;

/**
 * 读/搜索路由目标。
 * - file：file-backed scheme 且 URL 定位出本地路径；经文件系统管道读取
 * - resource：其余；经 resolve 解析 url.href
 */
export type UrlTarget =
	| { kind: 'file'; url: InternalUrl; spec: SchemeSpec; path: string; sel?: string }
	| { kind: 'resource'; url: InternalUrl; spec: SchemeSpec; sel?: string };

/** 单斜杠别名归一后的已注册层级 URL。 */
interface RegisteredUrl {
	/** 归一后的 scheme://… 输入 */
	url: string;
	/** 小写 scheme */
	scheme: string;
	handler: ProtocolHandler;
}

/** 选择器剥离后的路径 + 选择器 */
export interface SplitUrlResult {
	/** 剥离后的 URL/路径 */
	path: string;
	/** 尾部读选择器（无则缺省） */
	sel?: string;
}

/** 写操作审批决策（tier 携带 policyKey 供按设备配置规则匹配） */
export type UrlWriteTierDecision = UrlToolTier | { tier: UrlToolTier; policy?: string; reason?: string; policyKey?: string };

/**
 * 从层级 scheme://rest 输入切出小写 scheme 与余下文本。
 * @param input 归一后的 URL 输入
 * @returns scheme 与 rest；非层级 URL 时 undefined
 */
function splitUrlScheme(input: string): { scheme: string; rest: string } | undefined {
	const match = /^([a-z][a-z0-9+.-]*):\/\//i.exec(input);
	return match ? { scheme: match[1].toLowerCase(), rest: input.slice(match[0].length) } : undefined;
}

/**
 * 内部 URL 变体：按 spec 剥离尾部读选择器。
 *
 * 仅 spec.selectors 为 lines 的 scheme 剥离；服务端定义 URI（opaque）、
 * 无选择器 scheme 与未注册 scheme 原样传递。迭代剥离选择器形片段
 * （含畸形形态如 :-N-M），交由上层统一报选择器错误。
 * authority 后无 /path 时尾部 :N 是端口而非选择器（portAuthority）。
 * @param rawPath 原始 URL 串
 * @param specOf scheme → spec 解析器
 * @returns 剥离后的路径与选择器
 */
function splitInternalUrlSel(
	rawPath: string,
	specOf: (scheme: string) => SchemeSpec | undefined,
): SplitUrlResult {
	const url = splitUrlScheme(rawPath);
	if (!url) return { path: rawPath };
	const spec = specOf(url.scheme);
	if (spec?.selectors !== 'lines') return { path: rawPath };
	// info authority 后无路径时尾部 :N 是端口（ssh://host:2222）而非选择器
	if (spec.portAuthority && !url.rest.includes('/')) return { path: rawPath };

	const schemeEnd = rawPath.length - url.rest.length;
	let pathPart = rawPath;
	const chunks: string[] = [];
	for (;;) {
		const colon = pathPart.lastIndexOf(':');
		// info 不越过 scheme 分隔符 ://
		if (colon < schemeEnd) break;
		const tail = pathPart.slice(colon + 1);
		if (!INTERNAL_URL_SELECTOR_PART_RE.test(tail)) break;
		chunks.unshift(tail);
		pathPart = pathPart.slice(0, colon);
	}
	if (chunks.length === 0) return { path: rawPath };
	return { path: pathPart, sel: chunks.join(':') };
}

/**
 * 进程级 scheme 注册表；工具经其 spec 驱动 API 路由内部 URL。
 * 构造时不注册任何 handler：首期 10 scheme 由装配侧逐个 register
 * （注册时机交给装配侧，避免把非首期文件拖入编译图）。
 */
export class IdeUrlRouter {
	/** 进程级单例 */
	static #instance: IdeUrlRouter | undefined;

	/** scheme → handler 注册表（保持注册顺序） */
	#handlers = new Map<string, ProtocolHandler>();
	/** 承接未注册 scheme 资源解析的兜底 scheme（MCP 资源 URI） */
	readonly #resourceFallbackScheme: string;
	/** 兜底 handler 引用（未注册时为 undefined） */
	#resourceFallbackHandlerRef: ProtocolHandler | undefined;

	constructor() {
		// info 兜底 scheme 固定为 mcp（McpProtocolHandler 注册时自动接管）
		this.#resourceFallbackScheme = 'mcp';
	}

	/** 进程级路由器单例。 */
	static instance(): IdeUrlRouter {
		IdeUrlRouter.#instance ??= new IdeUrlRouter();
		return IdeUrlRouter.#instance;
	}

	/** 重置单例（测试用）。 */
	static resetForTests(): void {
		IdeUrlRouter.#instance = undefined;
	}

	/**
	 * 安装（或替换）handler.scheme 对应的 handler。spec 写策略与 handler 能力不一致时抛错：
	 * write() 存在当且仅当 write.via 为 handler；write.via 为 file 需可变 file-backed spec + locate()；
	 * sandbox scope 需 linkable + locateSync()（sandboxRoots 定位根用）。
	 * @param handler 待注册协议 handler
	 */
	register(handler: ProtocolHandler): void {
		const { scheme, spec } = handler;
		const via = spec.write?.via;
		// info 不变量一：via=handler ⇔ 有 write()
		if (via === 'handler' && !handler.write) {
			throw new Error(`${scheme}:// spec.write.via is "handler" but the handler lacks write()`);
		}
		if (via !== 'handler' && handler.write) {
			throw new Error(
				`${scheme}:// handler has write() but spec.write.via is ${via === undefined ? 'absent' : `"${via}"`}`,
			);
		}
		// info 不变量二：via=file 需 file backing + locate + 可变
		if (via === 'file') {
			if (spec.backing !== 'file') {
				throw new Error(`${scheme}:// spec.write.via "file" requires backing "file", not "${spec.backing}"`);
			}
			if (!handler.locate) throw new Error(`${scheme}:// spec.write.via "file" requires a locate() hook`);
			if (spec.immutable) throw new Error(`${scheme}:// spec.write.via "file" contradicts spec.immutable`);
		}
		// info 不变量三：sandbox scope 需 linkable + locateSync
		if (spec.write?.scope === 'sandbox' && (!spec.linkable || !handler.locateSync)) {
			throw new Error(`${scheme}:// spec.write.scope "sandbox" requires spec.linkable and a locateSync() hook`);
		}
		// info 兜底 handler 登记：mcp scheme 首个注册者自动成为资源兜底
		if (scheme.toLowerCase() === this.#resourceFallbackScheme) {
			this.#resourceFallbackHandlerRef = handler;
		}
		this.#handlers.set(scheme.toLowerCase(), handler);
	}

	/** 注销 scheme 的 handler；有注册时返回 true。 */
	unregister(scheme: string): boolean {
		return this.#handlers.delete(scheme.toLowerCase());
	}

	/** 已注册 scheme 的 handler（大小写不敏感）。 */
	getHandler(scheme: string): ProtocolHandler | undefined {
		return this.#handlers.get(scheme.toLowerCase());
	}

	/**
	 * scheme 是否由本路由器注册（大小写不敏感）。
	 * yuna 无「宿主可替换 scheme」场景：已注册即视为本路由器拥有。
	 * @param scheme scheme 名
	 * @returns 已注册时 true
	 */
	isBuiltin(scheme: string): boolean {
		return this.#handlers.has(scheme.toLowerCase());
	}

	/** 支持 host/path 补全的 scheme 列表（handler 实现 complete 者）。 */
	completionSchemes(): string[] {
		const schemes: string[] = [];
		for (const [scheme, handler] of this.#handlers) {
			if (handler.complete) schemes.push(scheme);
		}
		return schemes;
	}

	/**
	 * scheme://<query> 的 host/path 补全候选。
	 * scheme 未知或未实现补全时返回 null（调用方视为无候选）。
	 * @param scheme scheme 名
	 * @param query 已键入的部分
	 * @param context 调用方上下文
	 * @returns 候选列表；不支持时 null
	 */
	async complete(scheme: string, query: string, context?: ResolveContext): Promise<UrlCompletion[] | null> {
		const handler = this.#handlers.get(scheme.toLowerCase());
		if (!handler?.complete) return null;
		return handler.complete(query, context);
	}

	/** 已注册 scheme 的声明 spec（大小写不敏感）。 */
	spec(scheme: string): SchemeSpec | undefined {
		return this.#handlers.get(scheme.toLowerCase())?.spec;
	}

	/** 全部已注册 scheme 的 spec（按注册顺序）。 */
	specs(): ReadonlyMap<string, SchemeSpec> {
		const specs = new Map<string, SchemeSpec>();
		for (const [scheme, handler] of this.#handlers) specs.set(scheme, handler.spec);
		return specs;
	}

	/**
	 * 把声明了 singleSlashAlias 的 scheme 误拼形态改写为 scheme://x：
	 * 单斜杠别名（local:/x）与文件路径前缀粘连（/home/repo/local://x）。
	 * 其余输入原样通过。
	 * @param input 原始输入
	 * @returns 归一后的 URL
	 */
	normalize(input: string): string {
		// info 首个合法 scheme 生效：后续 local:// 文本属于 URL 自身路径
		if (!URL_PREFIX_RE.test(input)) {
			for (const segment of input.matchAll(PREFIXED_URL_SEGMENT_RE)) {
				if (this.#handlers.get(segment[1].toLowerCase())?.spec.singleSlashAlias) {
					return input.slice((segment.index ?? 0) + 1);
				}
			}
		}
		const match = SINGLE_SLASH_ALIAS_RE.exec(input);
		if (!match || !this.#handlers.get(match[1].toLowerCase())?.spec.singleSlashAlias) return input;
		return `${match[1]}://${input.slice(match[0].length)}`;
	}

	/** input（normalize 后）是否为已注册 scheme 的层级 scheme:// URL。 */
	canHandle(input: string): boolean {
		return this.#registered(input) !== undefined;
	}

	/**
	 * read 能否经原生 handler 或 MCP 资源兜底解析该 URL。
	 * MCP 资源可用任意自定义 scheme 且可为不透明形态（urn:example:document）。
	 * @param input 原始输入
	 * @returns 可解析时 true
	 */
	canResolve(input: string): boolean {
		const normalized = this.normalize(input);
		const scheme = extractUriScheme(normalized);
		if (!scheme) return false;
		// info 已注册 handler 仅接受层级 scheme:// 形态；不透明输入只能走 MCP 兜底
		if (this.#handlers.has(scheme)) return this.canHandle(normalized);
		return this.#isResourceFallbackScheme(scheme);
	}

	/**
	 * normalize 后按 spec 剥离尾部读选择器。非 URL 与未知 scheme 原样通过。
	 * @param input 原始输入
	 * @returns 剥离结果（路径 + 可选选择器）
	 */
	split(input: string): SplitUrlResult {
		return splitInternalUrlSel(this.normalize(input), (scheme) => this.spec(scheme));
	}

	/**
	 * 变更类工具的 URL 目标（normalize 后）剥离整文件展示选择器（:raw/:conflicts），
	 * 使其与 read 寻址一致。其余选择器（行范围、raw:1-20、畸形 :-10）抛错：
	 * 写工具面向整文件，丢弃选择器会改写调用方未指名的字节。非 URL 原样通过。
	 * @param input 原始输入
	 * @param tool 工具名（错误消息用）
	 * @returns 剥离后的 URL
	 */
	peelWriteSelector(input: string, tool: string): string {
		const { path, sel } = this.split(input);
		if (sel === undefined) return path;
		// 设备 URL 的审批按未剥离 URL 判定：剥离 :raw 会把设备调用降级到通用写策略
		if (this.#registered(path)?.handler.spec.backing === 'device') {
			throw new Error(
				`${tool} does not accept the trailing selector ":${sel}" on a device URL. Remove it.`,
			);
		}
		if (WHOLE_FILE_SELECTOR_RE.test(sel)) return path;
		throw new Error(
			`${tool} does not accept the trailing selector ":${sel}" — it addresses a whole file. ` +
				`Remove ":${sel}", or if the filename truly ends with it, percent-encode the ":" as %3A.`,
		);
	}

	/**
	 * 路由读/搜索目标。非路由 URL（含 MCP 兜底判定失败）返回 null。
	 * @param input 原始输入
	 * @param context 调用方上下文
	 * @returns 路由目标；非 URL 时 null
	 */
	async target(input: string, context?: ResolveContext): Promise<UrlTarget | null> {
		const { path: bare, sel } = this.split(input);
		const scheme = extractUriScheme(bare);
		if (!scheme) return null;
		// info 已注册 handler 仅接受层级 scheme:// 形态
		const registered = this.#handlers.get(scheme);
		const handler = registered
			? this.canHandle(bare)
				? registered
				: undefined
			: this.#resourceFallbackHandlerOf(scheme);
		if (!handler) return null;
		const url = parseInternalUrl(bare);
		const spec = handler.spec;
		// info file-backed 且有 locate：尝试定位本地路径，命中走文件管道
		if (spec.backing === 'file' && handler.locate) {
			const located = await handler.locate(url, context);
			if (located !== null) return { kind: 'file', url, spec, path: located, sel };
		}
		return { kind: 'resource', url, spec, sel };
	}

	/** handler.locate（已剥读选择器）；scheme 无 locate 或 URL 无本地后备时 null。 */
	async locate(input: string, context?: ResolveContext, options?: LocateOptions): Promise<string | null> {
		const registered = this.#registered(input);
		if (!registered?.handler.locate) return null;
		return registered.handler.locate(parseInternalUrl(this.split(registered.url).path), context, options);
	}

	/**
	 * locate 或抛错。可定位、不可变、非远端 scheme 从会话本地存储解析，
	 * 解析失败诊断未命中原因；否则报「无本地文件后备」（远端/虚拟附 read 提示）。
	 * @param input 原始输入
	 * @param action 动作词（错误消息用，如 load）
	 * @param context 调用方上下文
	 * @param options locate 选项
	 * @returns 本地路径
	 */
	async requireLocal(
		input: string,
		action: string,
		context?: ResolveContext,
		options?: LocateOptions,
	): Promise<string> {
		const located = await this.locate(input, context, { ...options, localOnly: true });
		if (located !== null) return located;
		const registered = this.#registered(input);
		const spec = registered?.handler.spec;
		// info 可定位不可变非远端：经 resolve 诊断未命中原因
		if (registered?.handler.locate && spec?.immutable && spec.backing !== 'remote') {
			try {
				await registered.handler.resolve(parseInternalUrl(this.split(registered.url).path), context);
			} catch (error) {
				if (context?.signal?.aborted) throw error;
				throw new Error(`Cannot ${action} ${input}: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
		const scheme = extractUriScheme(this.normalize(input));
		const message = `Cannot ${action} ${scheme ?? input}:// URL: no local file backs ${input}`;
		if (spec?.backing === 'remote' || spec?.backing === 'virtual') {
			throw new Error(`${message}. Use \`read ${input}\` to inspect it.`);
		}
		throw new Error(message);
	}

	/**
	 * input 是否为含 glob 段的已注册 URL。authority 视为首段（portAuthority 除外）；
	 * query（?key=…）与 fragment 永不 glob。
	 * @param input 原始输入
	 * @returns 含 glob 时 true
	 */
	isGlob(input: string): boolean {
		const glob = this.#globSegments(input);
		return glob !== undefined && glob.firstGlob !== -1;
	}

	/** 渲染层同步 locate；仅 linkable scheme。绝不抛错。 */
	locateSync(input: string, context?: ResolveContext): string | undefined {
		const registered = this.#registered(input);
		if (!registered?.handler.spec.linkable || !registered.handler.locateSync) return undefined;
		let parsed: InternalUrl;
		try {
			parsed = parseInternalUrl(this.split(registered.url).path);
		} catch {
			return undefined;
		}
		return registered.handler.locateSync(parsed, context);
	}

	/**
	 * 全部 sandbox 类别可写 scheme 的绝对根（plan 模式保持可写），
	 * 经 locateSync 按 context 定位；register 已强制此类 scheme linkable。
	 * @param context 调用方上下文
	 * @returns 根路径列表
	 */
	sandboxRoots(context?: ResolveContext): string[] {
		const roots: string[] = [];
		for (const [scheme, handler] of this.#handlers) {
			if (handler.spec.write?.scope !== 'sandbox') continue;
			const root = this.locateSync(`${scheme}://`, context);
			if (root !== undefined) roots.push(path.resolve(root));
		}
		return roots;
	}

	/** input 背后可搜索的叶子文档（enumerate）；scheme 不可枚举时 null。 */
	async enumerate(input: string, context?: ResolveContext): Promise<Array<{ url: string; content: string }> | null> {
		const registered = this.#registered(input);
		if (!registered?.handler.enumerate) return null;
		return registered.handler.enumerate(parseInternalUrl(registered.url), context);
	}

	/** input 的远端单条命令检索；scheme 不支持远端搜索时 null。 */
	async searchRemote(
		input: string,
		query: UrlRemoteSearchQuery,
		context?: ResolveContext,
	): Promise<UrlRemoteSearchResult | null> {
		const registered = this.#registered(input);
		if (!registered?.handler.searchRemote) return null;
		return registered.handler.searchRemote(parseInternalUrl(registered.url), query, context);
	}

	/** 已注册 input 的解析 URL 与 spec（write 工具路由与门禁用）；非 URL 时 undefined。 */
	writeTarget(input: string): { url: InternalUrl; spec: SchemeSpec } | undefined {
		const registered = this.#registered(input);
		return registered && { url: parseInternalUrl(registered.url), spec: registered.handler.spec };
	}

	/**
	 * 文件编辑类工具能否写 input 定位的文件：scheme 可变且写由工具执行（via=file）。
	 * @param input 原始输入
	 * @returns 可写时 true
	 */
	fileWritable(input: string): boolean {
		const spec = this.#registered(input)?.handler.spec;
		return spec?.write?.via === 'file' && !spec.immutable;
	}

	/**
	 * 写 input 的审批决策：scheme 的 spec.write.tier。非 URL 返回 write；
	 * 已注册但无 spec.write 的 scheme 在门禁即拒绝为只读（不弹审批）。
	 * @param input 原始输入
	 * @param content 写入内容
	 * @param session 调用会话
	 * @returns 审批档位决策
	 */
	writeTier(input: string, content: string | undefined, session: UrlToolSession | undefined): UrlWriteTierDecision {
		const registered = this.#registered(input);
		if (!registered) return 'write';
		const policy = registered.handler.spec.write;
		if (!policy) return { tier: 'write', policy: 'deny', reason: `${registered.scheme}:// URLs are read-only` };
		return policy.tier(parseInternalUrl(registered.url), content, session);
	}

	/**
	 * text 中任意位置出现的全部已注册 scheme:// 的最大 spec.readTier（子串扫描，fail-closed）。默认 read。
	 * @param text 待扫描文本
	 * @returns 最大读档位
	 */
	readTier(text: string): UrlToolTier {
		const lower = text.toLowerCase();
		let tier: UrlToolTier = 'read';
		for (const [scheme, handler] of this.#handlers) {
			const schemeTier = handler.spec.readTier ?? 'read';
			if (TIER_RANK[schemeTier] <= TIER_RANK[tier]) continue;
			if (lower.includes(`${scheme}://`)) tier = schemeTier;
		}
		return tier;
	}

	/** 按注册顺序渲染 host 可用 scheme 的 promptDoc 行。 */
	describe(host: SchemeHost): string[] {
		const lines: string[] = [];
		for (const handler of this.#handlers.values()) {
			const line = handler.promptDoc?.(host);
			if (line !== undefined) lines.push(line);
		}
		return lines;
	}

	/** 按注册顺序渲染长尾语法条目（help://read/urls 正文）。 */
	reference(): string[] {
		const lines: string[] = [];
		for (const handler of this.#handlers.values()) {
			const line = handler.promptReference?.();
			if (line !== undefined) lines.push(line);
		}
		return lines;
	}

	/** 未注册 scheme 是否可走资源兜底（file/http/https 排除 + 兜底 handler 已注册） */
	#isResourceFallbackScheme(scheme: string): boolean {
		return !['file', 'http', 'https'].includes(scheme) && this.#resourceFallbackHandlerRef !== undefined;
	}

	/** 未注册 scheme 的资源兜底 handler */
	#resourceFallbackHandlerOf(scheme: string): ProtocolHandler | undefined {
		return this.#isResourceFallbackScheme(scheme) ? this.#resourceFallbackHandlerRef : undefined;
	}

	/** 已注册 scheme 的归一层级 URL 与 handler；否则 undefined。 */
	#registered(input: string): RegisteredUrl | undefined {
		const url = this.normalize(input);
		const split = splitUrlScheme(url);
		const handler = split ? this.#handlers.get(split.scheme) : undefined;
		return handler && split ? { url, scheme: split.scheme, handler } : undefined;
	}

	/**
	 * 已注册 URL 的 authority + path 段（query/fragment 已切），及首个 glob 段下标（-1 无）。
	 */
	#globSegments(input: string): (RegisteredUrl & { segments: string[]; firstGlob: number }) | undefined {
		const registered = this.#registered(input);
		if (!registered) return undefined;
		const rest = registered.url.slice(registered.scheme.length + 3);
		const fragment = rest.indexOf('#');
		const beforeFragment = fragment === -1 ? rest : rest.slice(0, fragment);
		const query = beforeFragment.search(QUERY_START_RE);
		const segments = (query === -1 ? beforeFragment : beforeFragment.slice(0, query)).split('/');
		const firstGlob = segments.findIndex(
			(segment, index) => (index > 0 || !registered.handler.spec.portAuthority) && GLOB_CHARS_RE.test(segment),
		);
		return { ...registered, segments, firstGlob };
	}

	/** 按已注册协议 handler 路由（带 MCP 兜底开关） */
	#route(input: string, allowResourceFallback = false): { parsed: InternalUrl; handler: ProtocolHandler } {
		const parsed = parseInternalUrl(this.normalize(input));
		const scheme = parsed.protocol.replace(/:$/, '').toLowerCase();
		const handler =
			this.#handlers.get(scheme) ?? (allowResourceFallback ? this.#resourceFallbackHandlerOf(scheme) : undefined);
		if (!handler) {
			const available = Array.from(this.#handlers.keys())
				.map((candidate) => `${candidate}://`)
				.join(', ');
			throw new Error(`Unknown protocol: ${scheme}://\nSupported: ${available || 'none'}`);
		}
		return { parsed, handler };
	}

	/**
	 * 经已注册协议 handler 解析内部 URL。
	 * immutable 以 spec 默认兜底（handler 未显式设置时）。
	 * @param input 原始输入
	 * @param context 调用方上下文
	 * @returns 解析资源
	 */
	async resolve(input: string, context?: ResolveContext): Promise<InternalResource> {
		const { parsed, handler } = this.#route(input, true);
		const resource = await handler.resolve(parsed, context);
		return { ...resource, immutable: resource.immutable ?? handler.spec.immutable };
	}

	/**
	 * 经已注册协议 handler 写内部 URL。返回 handler 的模型可见结果（如有）。
	 * @param input 原始输入
	 * @param content 写入内容
	 * @param context 写上下文
	 * @returns handler 结果；无产物时 void
	 */
	async write(input: string, content: string, context?: WriteContext): Promise<InternalWriteResult | void> {
		const { parsed, handler } = this.#route(input);
		if (!handler.write) {
			const scheme = parsed.protocol.replace(/:$/, '').toLowerCase();
			throw new Error(`${scheme}:// URLs are read-only for write; use the protocol-specific tool for mutations.`);
		}
		return await handler.write(parsed, content, context);
	}
}
