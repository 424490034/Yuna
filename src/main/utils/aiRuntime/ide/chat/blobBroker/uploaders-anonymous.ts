/**
 * blobBroker/uploaders-anonymous — 匿名图床上传器（缺省 0x0.st）。
 *
 * 职责：向固定匿名端点 POST multipart 图片，响应正文即公网 URL；
 * 任何失败返回 null（上层继续回退或使用 base64），不抛出阻断发送。
 */

import type { EndpointLookup } from './endpointNetworkPolicy';
import { guardedFetch } from './guardedFetch';
import type { UrlUploadInput, UrlUploadResult, UrlUploader } from './types';
import { readResponseText, withTimeoutSignal } from './timeout';

/** 0x0.st 上传端点 */
const ZERO_X_ZERO_ENDPOINT = 'https://0x0.st';

/** 缺省上传超时（毫秒） */
const DEFAULT_TIMEOUT_MS = 20_000;

/** 上传请求 User-Agent（便于公共图床识别来源） */
const USER_AGENT = 'yuna-blob-broker/1.0';

/** 校验返回地址（仅 http/https 且无凭证） */
function normalizeResultUrl(value: string): string | null {
	const trimmed = value.trim();
	if (!trimmed) {
		return null;
	}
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

/** 匿名上传器选项 */
export interface AnonymousUploaderOptions {
	/** 请求实现 */
	fetchImpl?: typeof globalThis.fetch;
	/** 单次上传超时（毫秒） */
	timeoutMs?: number;
	/** 端点覆盖（测试使用） */
	endpoint?: string;
	/** DNS 解析器覆盖（测试） */
	lookupFn?: EndpointLookup;
}

/** 创建 0x0.st 风格匿名上传器 */
export function createAnonymousUploader(
	options?: AnonymousUploaderOptions,
): UrlUploader {
	const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
	const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const endpoint = options?.endpoint ?? ZERO_X_ZERO_ENDPOINT;

	return {
		async upload(input: UrlUploadInput): Promise<UrlUploadResult | null> {
			if (input.signal?.aborted) {
				return null;
			}
			const form = new FormData();
			form.append(
				'file',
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
								headers: { 'User-Agent': USER_AGENT },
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
						const url = normalizeResultUrl(text);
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
