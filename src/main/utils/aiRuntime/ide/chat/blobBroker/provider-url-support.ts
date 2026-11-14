/**
 * blobBroker/provider-url-support — 模型是否支持服务端拉取远端图片 URL。
 *
 * 采用保守放行：仅对已确认会拉取 URL 的厂商/端点改写；
 * 未知端点继续使用 base64，避免把不支持的图片 URL 发给 provider 导致 400。
 */

import type { BlobBrokerProviderContext } from './types';

/** 图片 URL 能力已知的厂商 */
const URL_CAPABLE_VENDORS = new Set([
	'openai',
	'azure',
	'openrouter',
	'groq',
	'xai',
	'mistral',
	'together',
	'fireworks',
	'google',
	'google-vertex',
	'anthropic',
]);

/** 图片 URL 能力已知的端点主机 */
const URL_CAPABLE_HOSTS = new Set([
	'api.openai.com',
	'openrouter.ai',
	'api.groq.com',
	'api.x.ai',
	'api.mistral.ai',
	'api.together.xyz',
	'api.fireworks.ai',
	'generativelanguage.googleapis.com',
	'api.anthropic.com',
]);

/** 读取端点主机（非法返回空串） */
function hostOf(baseUrl: string): string {
	try {
		return new URL(baseUrl).hostname.toLowerCase();
	} catch {
		return '';
	}
}

/** 判断是否 Moonshot/Kimi 原生端点（拒绝远端图片 URL） */
function isMoonshotNative(provider: BlobBrokerProviderContext): boolean {
	const vendor = provider.vendorId.toLowerCase();
	const host = hostOf(provider.baseUrl);
	return (
		vendor.includes('moonshot') ||
		vendor.includes('kimi') ||
		host.includes('moonshot') ||
		host.includes('kimi')
	);
}

/**
 * 判断本轮模型是否支持服务端拉取远端图片 URL。
 * @param provider 模型上下文
 * @returns 支持返回 true
 */
export function supportsRemoteImageUrls(provider: BlobBrokerProviderContext): boolean {
	if (isMoonshotNative(provider)) {
		return false;
	}
	if (provider.apiProtocol === 'anthropic-messages') {
		return (
			provider.vendorId.toLowerCase() === 'anthropic' ||
			hostOf(provider.baseUrl) === 'api.anthropic.com'
		);
	}
	if (
		provider.apiProtocol !== 'openai-responses' &&
		provider.apiProtocol !== 'openai-completions' &&
		provider.apiProtocol !== 'google-gemini'
	) {
		return false;
	}
	const vendor = provider.vendorId.toLowerCase();
	const host = hostOf(provider.baseUrl);
	return URL_CAPABLE_VENDORS.has(vendor) || URL_CAPABLE_HOSTS.has(host);
}
