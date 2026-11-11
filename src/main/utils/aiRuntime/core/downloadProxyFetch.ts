// info 本地下载代理 fetch 工厂：把当前生效代理套到任意下载 fetch 实现外层
// info 未启用代理/构建失败时原样返回 fallback，不阻断下载主流程

import { resolveProxyFetch } from './proxyFetch';
import { resolveDownloadProxy } from './downloadProxyStore';

/**
 * 为下载链路解析代理 fetch：
 * 代理未启用或通道构建失败时返回 fallback；启用时返回带本次绕过规则的代理 fetch。
 */
export async function resolveDownloadProxyFetch(
	fallback: typeof globalThis.fetch,
): Promise<typeof globalThis.fetch> {
	const resolved = resolveDownloadProxy();
	if (!resolved.enabled || !resolved.url) {
		return fallback;
	}
	const proxied = await resolveProxyFetch(resolved.url, resolved.noProxyRules);
	return proxied ?? fallback;
}
