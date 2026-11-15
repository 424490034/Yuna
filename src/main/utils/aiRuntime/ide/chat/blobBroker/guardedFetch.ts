/**
 * blobBroker/guardedFetch — 出站上传的有界重定向 + 逐跳地址校验。
 *
 * 每次请求（含重定向每一跳）先做 DNS 解析后的网段校验，再以 redirect=manual 发出；
 * 重定向最多 5 跳，跨域时仅保留安全头白名单（认证/会话头一律剥离），
 * POST 遇到 301/302/303 按标准语义降级为 GET。
 */

import type { LookupAddress } from 'node:dns';
import { isIP } from 'node:net';
import { Agent } from 'undici';
import {
	resolveSelfHostedEndpointForNetwork,
	type EndpointLookup,
} from './endpointNetworkPolicy';

/** 缺省最大重定向次数（需求上限 ≤5） */
const DEFAULT_MAX_REDIRECTS = 5;

/** 视为重定向的状态码 */
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** 跨域重定向允许保留的安全请求头（不含任何认证/会话凭据） */
const SAFE_REDIRECT_HEADERS = ['content-type', 'accept', 'user-agent'];

/** 按已校验 IP 固定的 undici 连接池（避免 DNS rebinding 二次解析） */
const pinnedAgents = new Map<string, Agent>();

/** 固定连接池句柄（记录缓存键，失败时可精确移除） */
interface PinnedDispatcher {
	/** 已校验地址（缓存键） */
	address: string;
	/** undici 连接池 */
	agent: Agent;
}

/** Node 自定义 lookup 回调（地址既可为单值也可为数组） */
type PinnedLookupCallback = (
	error: NodeJS.ErrnoException | null,
	address: string | LookupAddress[],
	family?: number,
) => void;

/** 构造兼容 all:true 的固定地址 lookup（Node 24 要求数组形态） */
function pinnedLookup(
	address: string,
	family: number,
): (hostname: string, options: { all?: boolean }, callback: PinnedLookupCallback) => void {
	return (_hostname, options, callback) => {
		// info all:true 时回调必须返回地址数组，否则 Node 抛 ERR_INVALID_IP_ADDRESS
		if (options.all) {
			callback(null, [{ address, family }]);
			return;
		}
		callback(null, address, family);
	};
}

/** 为已校验地址构建固定 lookup 的 dispatcher（仅全局 fetch 生效） */
function resolvePinnedDispatcher(
	addresses: readonly string[] | undefined,
): PinnedDispatcher | undefined {
	const address = addresses?.[0];
	if (!address) {
		return undefined;
	}
	const cached = pinnedAgents.get(address);
	if (cached) {
		return { address, agent: cached };
	}
	const family = isIP(address);
	if (family === 0) {
		return undefined;
	}
	const agent = new Agent({
		connect: { lookup: pinnedLookup(address, family) },
	});
	pinnedAgents.set(address, agent);
	return { address, agent };
}

/** 移除失败的固定连接池，避免后续请求复用坏 Agent */
function evictPinnedDispatcher(dispatcher: PinnedDispatcher): void {
	if (pinnedAgents.get(dispatcher.address) === dispatcher.agent) {
		pinnedAgents.delete(dispatcher.address);
	}
}

/** 受保护请求拦截结果 */
export interface GuardedFetchOptions {
	/** 初始 URL */
	url: string;
	/** 请求初始化参数 */
	init: RequestInit;
	/** 底层 fetch */
	fetchImpl: typeof globalThis.fetch;
	/** DNS 解析器覆盖（测试） */
	lookupFn?: EndpointLookup;
	/** 最大重定向次数覆盖 */
	maxRedirects?: number;
}

/** 判断方法是否为 POST（301/302 需降级 GET） */
function isPostMethod(method: string | undefined): boolean {
	return (method ?? 'GET').toUpperCase() === 'POST';
}

/** 复制并删除指定请求头 */
function withoutHeaders(
	headers: HeadersInit | undefined,
	names: readonly string[],
): HeadersInit | undefined {
	if (!headers) {
		return headers;
	}
	const next = new Headers(headers);
	for (const name of names) {
		next.delete(name);
	}
	return next;
}

/** 仅保留白名单内的请求头（其余一律丢弃） */
function pickHeaders(
	headers: HeadersInit | undefined,
	names: readonly string[],
): HeadersInit | undefined {
	if (!headers) {
		return headers;
	}
	const source = new Headers(headers);
	const next = new Headers();
	for (const name of names) {
		const value = source.get(name);
		if (value !== null) {
			next.set(name, value);
		}
	}
	return next;
}

/** 丢弃响应体（释放连接；失败不影响结论） */
async function cancelBody(response: Response): Promise<void> {
	try {
		await response.body?.cancel();
	} catch {
		/* 响应体已消费或不可取消 */
	}
}

/**
 * 带 SSRF 防护的 fetch：逐跳校验地址并限制重定向次数。
 * @param options URL、初始化参数、底层 fetch 与可选注入
 * @returns 最终响应；校验失败/超限/循环重定向返回 null
 */
export async function guardedFetch(options: GuardedFetchOptions): Promise<Response | null> {
	const maxRedirects = Math.max(
		0,
		Math.floor(options.maxRedirects ?? DEFAULT_MAX_REDIRECTS),
	);
	const visited = new Set<string>();
	let currentUrl = options.url;
	let currentInit: RequestInit = { ...options.init };
	let redirects = 0;
	for (;;) {
		const validated = await resolveSelfHostedEndpointForNetwork({
			endpoint: currentUrl,
			...(options.lookupFn ? { lookupFn: options.lookupFn } : {}),
		});
		if (!validated.ok) {
			return null;
		}
		if (visited.has(validated.url)) {
			return null;
		}
		visited.add(validated.url);
		// info 外部信号已中止：不再发起请求（避免底层 fetch 收到已中止信号后悬挂）
		if (currentInit.signal?.aborted) {
			return null;
		}
		// info 固定已校验 IP，防止校验后 DNS 重绑定到私网地址
		const pinned =
			options.fetchImpl === globalThis.fetch
				? resolvePinnedDispatcher(validated.addresses)
				: undefined;
		const requestInit = {
			...currentInit,
			redirect: 'manual' as const,
			...(pinned ? { dispatcher: pinned.agent } : {}),
		};
		let response: Response;
		try {
			response = await options.fetchImpl(
				validated.url,
				requestInit as unknown as RequestInit,
			);
		} catch (error) {
			// info 连接失败可能来自坏连接池，移除后下次请求重建
			if (pinned) {
				evictPinnedDispatcher(pinned);
			}
			throw error;
		}
		if (!REDIRECT_STATUSES.has(response.status)) {
			return response;
		}
		const location = response.headers.get('location');
		if (!location) {
			await cancelBody(response);
			return null;
		}
		redirects += 1;
		if (redirects > maxRedirects) {
			await cancelBody(response);
			return null;
		}
		let nextUrl: string;
		try {
			nextUrl = new URL(location, validated.url).toString();
		} catch {
			await cancelBody(response);
			return null;
		}
		// info 跨域重定向改为安全头白名单：认证/代理/会话及自定义凭据头一律不跨域携带
		if (new URL(nextUrl).origin !== new URL(validated.url).origin) {
			currentInit = {
				...currentInit,
				headers: pickHeaders(currentInit.headers, SAFE_REDIRECT_HEADERS),
			};
		}
		// info 301/302/303 的 POST 按标准语义降级为 GET 并移除请求体
		if (
			response.status === 303 ||
			((response.status === 301 || response.status === 302) &&
				isPostMethod(currentInit.method))
		) {
			currentInit = {
				...currentInit,
				method: 'GET',
				body: undefined,
				headers: withoutHeaders(currentInit.headers, ['content-type']),
			};
		}
		await cancelBody(response);
		currentUrl = nextUrl;
	}
}
