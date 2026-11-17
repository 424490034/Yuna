// info Provider 级 HTTP 代理 fetch 工厂（per-provider proxy）
// info 三环境分支：
// info   - Bun 运行时：Bun 原生 fetch 的 init.proxy 扩展（HTTP 代理隧道）
// info   - Electron 主进程：per-proxy 专用 session（fromPartition + setProxy fixed_servers），
// info     经 session.fetch 走 Chromium 代理隧道（支持 http/https/socks4/socks5）
// info   - 裸 Node/测试：undici ProxyAgent dispatcher 注入（仅 http/https 代理）
// info
// info 设计约束：
// info   - 缓存只存「裸代理 fetch」（按 proxyUrl 归一化键，不含规则）；绕过规则由
// info     每次 resolve/wrap 调用现套外层注入，保证同 URL 规则变更即时生效（不留陈旧规则）
// info   - 外层每请求判定：调用方显式 init.proxy/unix 尊重调用方 → 不可解析 URL 直连透传
// info     → 本地/元数据主机与 NO_PROXY 规则绕过直连 → 否则走裸代理通道
// info   - 构建失败降级为 null（调用方回退默认 fetch 链），不阻断主流程

import { aiLogger } from '../../logger';
import {
	isValidProxyUrl,
	normalizeProxyUrl,
} from '../../../../shared/ide/proxySettings';
import { isLocalOrMetadataHost, proxyLogTarget, shouldBypassProxy } from './proxyCore';

// info 重新导出保持既有调用方 import 兼容
export { isValidProxyUrl };

// info Electron session 类型（宽松引用避免顶层 import electron）
type ProxySession = {
	setProxy: (config: {
		mode: 'fixed_servers';
		proxyRules: string;
	}) => Promise<void>;
	fetch?: typeof globalThis.fetch;
};

// info per-proxy session 缓存（含创建 Promise，防并发重建）
const proxySessionCache = new Map<string, Promise<ProxySession | null>>();

// info 裸代理 fetch 缓存（键=归一化 proxyUrl，值=创建 Promise；仅存通道本身，不含规则）
const proxyFetchCache = new Map<string, Promise<typeof globalThis.fetch | null>>();

// info 运行时注入：worker 线程无法访问 Electron session，强制使用 Node undici 代理
let proxyRuntimeOverride: 'auto' | 'bun' | 'electron' | 'node' = 'auto';

/**
 * 注入代理运行时形态。
 * worker 入口在启动时设为 node，保证代理配置仍按任务生效（而不是静默直连）。
 */
export function setProxyFetchRuntime(runtime: 'auto' | 'bun' | 'electron' | 'node'): void {
	proxyRuntimeOverride = runtime;
	proxySessionCache.clear();
	proxyFetchCache.clear();
}

// info 哈希代理 URL 生成稳定分区名（分区名只允许安全字符）
function partitionKey(proxyUrl: string): string {
	let hash = 0;
	for (let i = 0; i < proxyUrl.length; i++) {
		hash = (hash * 31 + proxyUrl.charCodeAt(i)) | 0;
	}
	return `ai-proxy-${(hash >>> 0).toString(36)}`;
}

// info 解析目标 URL（不可解析时返回 null，调用方直连透传）
// info typeof 守卫：无 Request 全局的环境（jsdom 测试）instanceof 会抛 ReferenceError，
// info 若不防御会被误判为「不可解析」使代理整体失效
function tryParseTargetUrl(input: string | URL | Request): URL | null {
	try {
		const urlStr =
			typeof Request !== 'undefined' && input instanceof Request
				? input.url
				: input.toString();
		return new URL(urlStr);
	} catch {
		return null;
	}
}

// info Bun 运行时检测（Bun 原生 fetch 支持 RequestInit.proxy 扩展）
function isBunRuntime(): boolean {
	return (
		typeof Bun !== 'undefined' &&
		typeof (Bun as { fetch?: unknown }).fetch === 'function'
	);
}

// info 调用方显式携带 init.proxy/unix 时尊重调用方决策（最内层最具体）
function hasCallerSuppliedProxy(init: RequestInit | undefined): boolean {
	return Boolean(
		init && (('unix' in init && init.unix) || ('proxy' in init && init.proxy))
	);
}

// info 给裸代理 fetch 补 preconnect 占位（保持 typeof fetch 形状兼容）
function withPreconnect<T extends (...args: never[]) => unknown>(fn: T): typeof globalThis.fetch {
	return Object.assign(fn, {
		preconnect: async (): Promise<void> => {},
	}) as unknown as typeof globalThis.fetch;
}

// info Bun 裸代理通道：强制注入 init.proxy（绕过判定已由外层完成）
function createBunBareProxyFetch(proxyUrl: string): typeof globalThis.fetch {
	const bunFetch = (globalThis.fetch as typeof globalThis.fetch).bind(
		globalThis
	);
	const bare = (input: string | URL | Request, init?: RequestInit): Promise<Response> =>
		bunFetch(input, { ...init, proxy: proxyUrl } as RequestInit);
	return withPreconnect(bare);
}

// info 解析 per-proxy Electron session（专用分区 + fixed_servers 代理规则）
async function resolveProxySession(
	proxyUrl: string
): Promise<ProxySession | null> {
	const cached = proxySessionCache.get(proxyUrl);
	if (cached) return cached;

	const creating = (async (): Promise<ProxySession | null> => {
		try {
			const electron = await import('electron');
			const { session } = electron;
			if (!session?.fromPartition) return null;
			const ses = session.fromPartition(partitionKey(proxyUrl), {
				cache: false,
			});
			// info fixed_servers + 完整 proxyRules（支持 http://host:port / socks5://host:port / 裸 host:port）
			await ses.setProxy({ mode: 'fixed_servers', proxyRules: proxyUrl });
			return ses as unknown as ProxySession;
		} catch (err) {
			aiLogger.warn(
				`[proxyFetch] 创建代理 session 失败 (${proxyLogTarget(proxyUrl)}): ${err instanceof Error ? err.message : String(err)}`
			);
			return null;
		}
	})();
	proxySessionCache.set(proxyUrl, creating);
	return creating;
}

// info Electron 裸代理通道：专用 session.fetch（不做绕过判定，由外层负责）
async function createElectronBareProxyFetch(
	proxyUrl: string
): Promise<typeof globalThis.fetch | null> {
	try {
		const ses = await resolveProxySession(proxyUrl);
		const proxySession = ses as unknown as Electron.Session | null;
		if (!proxySession?.fetch) return null;
		const bare = async (
			input: string | URL | Request,
			init?: RequestInit
		): Promise<Response> => {
			// info ses.fetch 仅接受 string | Request，URL 需转换
			const target = input instanceof URL ? input.href : input;
			return proxySession.fetch(target as string, init);
		};
		return withPreconnect(bare);
	} catch (err) {
		aiLogger.warn(
			`[proxyFetch] Electron 代理 fetch 构建失败 (${proxyLogTarget(proxyUrl)}): ${err instanceof Error ? err.message : String(err)}`
		);
		return null;
	}
}

// info Node 裸代理通道：undici ProxyAgent dispatcher 注入（仅 http/https 代理）
async function createNodeBareProxyFetch(
	proxyUrl: string
): Promise<typeof globalThis.fetch | null> {
	// info undici ProxyAgent 不支持 socks 代理（socks 交由 Electron session 分支处理），
	// info 显式拒绝避免构造期通过、请求期才报错的延迟失败
	if (/^socks/i.test(proxyUrl)) {
		aiLogger.warn(
			`[proxyFetch] 裸 Node 环境不支持 socks 代理 (${proxyLogTarget(proxyUrl)})，回退默认 fetch 链`
		);
		return null;
	}
	try {
		const { ProxyAgent } = await import('undici');
		const dispatcher = new ProxyAgent(proxyUrl);
		const bare = async (
			input: RequestInfo | URL,
			init?: RequestInit
		): Promise<Response> =>
			globalThis.fetch(input, {
				...init,
				// info undici dispatcher 超出标准 RequestInit 类型，需断言
				...({ dispatcher } as unknown as RequestInit),
			} as RequestInit);
		return withPreconnect(bare);
	} catch (err) {
		aiLogger.warn(
			`[proxyFetch] undici ProxyAgent 构建失败 (${proxyLogTarget(proxyUrl)}): ${err instanceof Error ? err.message : String(err)}`
		);
		return null;
	}
}

// info 按运行时分支构建裸代理通道（无规则、无绕过判定）
async function createBareProxyFetchInner(
	proxyUrl: string
): Promise<typeof globalThis.fetch | null> {
	// info Bun 运行时：原生 fetch 的 init.proxy 扩展
	const runtime =
		proxyRuntimeOverride === 'auto'
			? isBunRuntime()
				? 'bun'
				: process.versions.electron
					? 'electron'
					: 'node'
			: proxyRuntimeOverride;
	if (runtime === 'bun') {
		return createBunBareProxyFetch(proxyUrl);
	}
	// info Electron 主进程：专用代理 session（Chromium 网络栈处理 CONNECT/SOCKS 隧道与代理认证）
	if (runtime === 'electron') {
		return createElectronBareProxyFetch(proxyUrl);
	}
	// info 裸 Node（测试）：undici ProxyAgent
	return createNodeBareProxyFetch(proxyUrl);
}

// info 取裸代理通道（按归一化 proxyUrl 缓存创建 Promise，含失败结果防重建风暴）
async function getBareProxyFetch(
	proxyUrl: string
): Promise<typeof globalThis.fetch | null> {
	const existing = proxyFetchCache.get(proxyUrl);
	if (existing) return existing;
	const creating = createBareProxyFetchInner(proxyUrl);
	proxyFetchCache.set(proxyUrl, creating);
	return creating;
}

/**
 * 给裸代理通道套每次调用的外层判定（规则来自本次调用，不进缓存）：
 * 调用方 init.proxy/unix → 不可解析 URL → 本地/元数据/NO_PROXY 绕过 → 否则走代理。
 * 不可解析 URL 直连透传（与默认链行为一致，不因包装而抛错）。
 */
function wrapBypassAround(
	bareFetch: typeof globalThis.fetch,
	noProxyRules: string[]
): typeof globalThis.fetch {
	const wrapped = async (
		input: string | URL | Request,
		init?: RequestInit
	): Promise<Response> => {
		// info 调用方显式代理决策优先
		if (hasCallerSuppliedProxy(init)) {
			return globalThis.fetch(input, init);
		}
		const urlObj = tryParseTargetUrl(input);
		// info 不可解析 URL 透传直连（不进入代理通道）
		if (!urlObj) {
			return globalThis.fetch(input, init);
		}
		if (shouldBypassProxy(urlObj, noProxyRules)) {
			// info 非本地主机的 NO_PROXY 命中单独留痕（本地主机绕过属常规，不刷日志）
			if (!isLocalOrMetadataHost(urlObj.hostname)) {
				aiLogger.debug(
					`[proxyFetch] NO_PROXY 绕过直连 host=${urlObj.host}`
				);
			}
			return globalThis.fetch(input, init);
		}
		return bareFetch(input, init);
	};
	return Object.assign(wrapped, {
		preconnect: async (): Promise<void> => {},
	}) as typeof globalThis.fetch;
}

/**
 * 解析 provider 级代理 fetch（裸通道缓存 + 本次规则外层）。
 * 返回 null 表示未配置/非法/构建失败 — 调用方回退默认 fetch 链（customFetch）。
 * 每次调用返回的包装持有本次 noProxyRules，规则变更即时生效（无陈旧缓存）。
 */
export async function resolveProxyFetch(
	proxyUrl: string | undefined,
	noProxyRules?: string[]
): Promise<typeof globalThis.fetch | null> {
	const normalized = normalizeProxyUrl(proxyUrl ?? '');
	if (!normalized || !isValidProxyUrl(normalized)) return null;

	const bare = await getBareProxyFetch(normalized);
	if (!bare) return null;
	return wrapBypassAround(bare, noProxyRules ?? []);
}

/**
 * 显式包装任意 fetch 实现以注入代理（语义同 resolveProxyFetch，direct 为调用方默认链）：
 * 每请求做调用方决策/可解析性/绕过判定，命中代理时经缓存裸通道发出。
 */
export function wrapFetchWithProxy(
	fetchImpl: typeof globalThis.fetch,
	proxyUrl: string | undefined,
	noProxyRules?: string[]
): typeof globalThis.fetch {
	const normalized = normalizeProxyUrl(proxyUrl ?? '');
	if (!normalized || !isValidProxyUrl(normalized)) {
		return fetchImpl;
	}
	const rules = noProxyRules ?? [];
	const wrapped = async (
		input: string | URL | Request,
		init?: RequestInit
	): Promise<Response> => {
		if (hasCallerSuppliedProxy(init)) {
			return fetchImpl(input, init);
		}
		const urlObj = tryParseTargetUrl(input);
		// info 不可解析 URL 与绕过目标直连调用方默认链
		if (!urlObj || shouldBypassProxy(urlObj, rules)) {
			if (urlObj && !isLocalOrMetadataHost(urlObj.hostname)) {
				aiLogger.debug(`[proxyFetch] NO_PROXY 绕过直连 host=${urlObj.host}`);
			}
			return fetchImpl(input, init);
		}
		const bare = await getBareProxyFetch(normalized);
		if (!bare) {
			return fetchImpl(input, init);
		}
		return bare(input, init);
	};
	return Object.assign(wrapped, {
		preconnect: async (): Promise<void> => {},
	}) as typeof globalThis.fetch;
}

// info 测试专用：清空 per-proxy 缓存（session 缓存无法跨测试复用）
export function clearProxyFetchCacheForTest(): void {
	proxySessionCache.clear();
	proxyFetchCache.clear();
}
