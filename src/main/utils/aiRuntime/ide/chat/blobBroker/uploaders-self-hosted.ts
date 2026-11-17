/**
 * blobBroker/uploaders-self-hosted — 自托管 HTTP 上传器。
 *
 * 职责：向用户配置的端点 POST multipart 图片，返回响应中的公网 URL；
 * 端点地址策略由 endpointPolicy 统一校验（https 仅公网、http 仅本机环回）；
 * 令牌只以 Authorization: Bearer 发送，不写日志。
 */

import { resolveSelfHostedEndpoint } from './endpointPolicy';
import type { EndpointLookup } from './endpointNetworkPolicy';
import { guardedFetch } from './guardedFetch';
import type { BlobBrokerSelfHostedSettings, UrlUploadInput, UrlUploadResult, UrlUploader } from './types';
import { readResponseText, withTimeoutSignal } from './timeout';

/** 缺省上传超时（毫秒） */
const DEFAULT_TIMEOUT_MS = 30_000;

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 校验返回的 URL（仅 http/https） */
function normalizeResultUrl(value: string): string | null {
	const trimmed = value.trim();
	try {
		const url = new URL(trimmed);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') {
			return null;
		}
		if (url.username || url.password) {
			return null;
		}
		return url.toString();
	} catch {
		return null;
	}
}

/** 从 JSON 载荷提取 URL（支持 url / link / data.url / file.url） */
function urlFromPayload(payload: unknown): string | null {
	if (typeof payload === 'string') {
		return normalizeResultUrl(payload);
	}
	if (!isRecord(payload)) {
		return null;
	}
	for (const key of ['url', 'link', 'href'] as const) {
		const value = payload[key];
		if (typeof value === 'string') {
			const url = normalizeResultUrl(value);
			if (url) {
				return url;
			}
		}
	}
	for (const key of ['data', 'file', 'result'] as const) {
		const nested = urlFromPayload(payload[key]);
		if (nested) {
			return nested;
		}
	}
	return null;
}

/** 解析响应体为 URL（先按 JSON，失败按纯文本） */
function parseResponseUrl(text: string): string | null {
	const trimmed = text.trim();
	if (!trimmed) {
		return null;
	}
	try {
		const parsed = JSON.parse(trimmed) as unknown;
		const fromJson = urlFromPayload(parsed);
		if (fromJson) {
			return fromJson;
		}
	} catch {
		/* 非 JSON 响应按纯文本处理 */
	}
	return normalizeResultUrl(trimmed);
}

/** 自托管上传器选项 */
export interface SelfHostedUploaderOptions {
	/** 请求实现 */
	fetchImpl?: typeof globalThis.fetch;
	/** 单次上传超时（毫秒） */
	timeoutMs?: number;
	/** DNS 解析器覆盖（测试） */
	lookupFn?: EndpointLookup;
}

/** 创建自托管 HTTP 上传器 */
export function createSelfHostedUploader(
	settings: BlobBrokerSelfHostedSettings,
	options?: SelfHostedUploaderOptions,
): UrlUploader | null {
	const resolved = resolveSelfHostedEndpoint(settings.endpoint);
	if (!resolved.ok) {
		// info 未配置视为链路跳过；配置非法则返回占位上传器，由链路记录原因后继续回退
		if (resolved.reason === 'not-configured') {
			return null;
		}
		return {
			unavailableReason: resolved.reason,
			/** 占位上传：端点非法时恒失败，由上传链记录原因并继续回退 */
			async upload(): Promise<UrlUploadResult | null> {
				return null;
			},
		};
	}
	const endpoint = resolved.url;
	const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
	const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const fieldName = settings.fieldName.trim() || 'file';
	const token = settings.token.trim();

	return {
		async upload(input: UrlUploadInput): Promise<UrlUploadResult | null> {
			if (input.signal?.aborted) {
				return null;
			}
			const form = new FormData();
			form.append(
				fieldName,
				new Blob([new Uint8Array(input.bytes)], { type: input.mimeType }),
				input.filename,
			);
			try {
				// info 响应头与响应体读取共用同一超时/取消作用域，避免 body 停滞导致挂起
				return await withTimeoutSignal(
					timeoutMs,
					async (signal) => {
						const response = await guardedFetch({
							url: endpoint,
							init: {
								method: 'POST',
								...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
								body: form,
								signal,
							},
							fetchImpl,
							...(options?.lookupFn ? { lookupFn: options.lookupFn } : {}),
						});
						if (!response) {
							return null;
						}
						if (!response.ok) {
							try {
								await response.body?.cancel();
							} catch {
								/* 状态码已足够 */
							}
							return null;
						}
						let text: string;
						try {
							text = await readResponseText(response, signal);
						} catch {
							return null;
						}
						const url = parseResponseUrl(text);
						if (!url) {
							return null;
						}
						return { url, bytes: input.bytes.length };
					},
					input.signal,
				);
			} catch {
				return null;
			}
		},
	};
}
