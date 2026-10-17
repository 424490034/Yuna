/**
 * 内部 URL 解析器：正确处理 host 段中的冒号。
 *
 * 标准 `new URL()` 会把冒号解释为端口分隔符，破坏 `skill://plugin:name`
 * 这类命名空间化内部 URL。本解析器先用正则提取各段，`new URL()` 失败时
 * 回退为手工组装的最小 URL 形对象。
 *
 * 所有解析内部 URL 的代码（路由器、协议 handler、工具）必须使用本函数，
 * 禁止直接调用 `new URL()`。
 */
import type { InternalUrl } from './ideUrlRouterTypes';

/** scheme + host 提取正则（host 允许冒号） */
const SCHEME_HOST_RE = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)/i;

/** pathname 提取正则（scheme://host 后的路径段） */
const PATHNAME_RE = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*(\/[^?#]*)?/i;

/**
 * 不透明 URI 形态（`urn:example:document`、`custom:item`）——
 * RFC 3986 scheme 后跟 `:` 且无 `//`；在 extractUriScheme 中单独守卫。
 */
const OPAQUE_URI_RE = /^([a-z][a-z0-9+.-]*):(.+)$/is;

/**
 * 读选择器链片段（`12`、`1-20,30+5`、`raw`、`raw:2-4`、`conflicts`），
 * 使 `Makefile:12`、`notes:raw` 不被误判为不透明 URI。
 */
const SELECTOR_CHUNK_SRC = String.raw`(?:raw|conflicts|-?\d+(?:[-+]\d+)?(?:,\d+(?:[-+]\d+)?)*)`;

/** 选择器链完整正则（冒号连接的多段选择器） */
const SELECTOR_CHAIN_RE = new RegExp(`^${SELECTOR_CHUNK_SRC}(?::${SELECTOR_CHUNK_SRC})*$`, 'i');

/**
 * 从 URI 形输入提取小写 scheme；非 URI 形返回 undefined。
 *
 * 同时接受层级形态（scheme://…）与不透明形态（scheme:rest）——
 * MCP 资源 URI 可能不透明（urn:example:document、custom:item）。
 * 不透明形态有三类路径样误报守卫：
 * - Windows 盘符路径（C:\…、C:/…、C:foo）——单字母 scheme
 * - 带扩展名文件名（foo.ts:50）——scheme 段含点
 * - 读选择器尾部（Makefile:12、README:raw:1-20）
 * @param input 待解析输入串
 * @returns 小写 scheme；不构成 URI 时 undefined
 */
export function extractUriScheme(input: string): string | undefined {
	// info 层级形态优先（scheme://host）
	const hierarchical = input.match(SCHEME_HOST_RE);
	if (hierarchical) return hierarchical[1].toLowerCase();
	// info 不透明形态（scheme:rest）
	const opaque = input.match(OPAQUE_URI_RE);
	if (!opaque) return undefined;
	const [, scheme, rest] = opaque;
	// info 守卫一：单字母 scheme 视为 Windows 盘符
	if (scheme.length === 1) return undefined;
	// info 守卫二：scheme 段含点视为带扩展名文件名
	if (scheme.includes('.')) return undefined;
	// info 守卫三：rest 为读选择器链视为「文件:行号」
	if (SELECTOR_CHAIN_RE.test(rest)) return undefined;
	return scheme.toLowerCase();
}

/**
 * 解析内部 URL 为 InternalUrl。
 *
 * 处理 `new URL()` 会失败的形态（如 `skill://plugin:name`，冒号非端口分隔）。
 * @param input 原始输入串
 * @returns 附加 rawHost/rawPathname/rawHref 的 InternalUrl
 * @throws 输入既无法被 URL 解析也不匹配 scheme://host 形态时抛错
 */
export function parseInternalUrl(input: string): InternalUrl {
	// info 先用正则提取 host 与 pathname（URL 解析失败时的回退依据）
	const hostMatch = input.match(SCHEME_HOST_RE);
	const pathMatch = input.match(PATHNAME_RE);

	// info parsed：标准 URL 或手工组装的最小 URL 形对象
	let parsed: URL;
	try {
		parsed = new URL(input);
	} catch {
		// info URL 解析失败——按正则匹配结果组装最小 URL 形对象
		if (!hostMatch) {
			throw new Error(`Invalid URL: ${input}`);
		}
		// info 构造前先从原始输入切出 hash 与 search
		const hashIdx = input.indexOf('#');
		const hash = hashIdx !== -1 ? input.slice(hashIdx) : '';
		const withoutHash = hashIdx !== -1 ? input.slice(0, hashIdx) : input;
		const queryIdx = withoutHash.indexOf('?');
		const search = queryIdx !== -1 ? withoutHash.slice(queryIdx) : '';
		const queryString = search.slice(1);

		// info 从正则捕获的 pathname 中剥除 search/hash 部分
		let rawPathname = pathMatch?.[1] ?? '';
		if (queryIdx !== -1 && rawPathname.includes('?')) {
			rawPathname = rawPathname.slice(0, rawPathname.indexOf('?'));
		}

		parsed = {
			protocol: `${hostMatch[1]}:`,
			hostname: hostMatch[2] ?? '',
			host: hostMatch[2] ?? '',
			pathname: rawPathname,
			href: input,
			search,
			hash,
			searchParams: new URLSearchParams(queryString),
		} as unknown as URL;
	}

	// info rawHost：正则捕获的原始 host（new URL 成功时也以正则为准，保留原始大小写）
	let rawHost = hostMatch ? hostMatch[2] : parsed.hostname;
	try {
		rawHost = decodeURIComponent(rawHost);
	} catch {
		// info 解码失败保持原样
	}

	// info 附加伪路径字段：rawPathname 保留规范化前的 .. 与 //；rawHref 保留原始字节
	const result = parsed as InternalUrl;
	result.rawHost = rawHost;
	result.rawPathname = pathMatch?.[1] ?? parsed.pathname;
	result.rawHref = input;
	return result;
}
