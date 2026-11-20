/**
 * blobBroker/provider-files — 模型 provider 原生文件上传（OpenAI / Anthropic Files API）。
 *
 * 职责：使用本轮模型解析出的凭证与 base URL 上传图片，返回远端 file id；
 * 仅对官方端点启用（避免把凭证发往任意兼容代理），临时失败有界重试一次，
 * 失败返回 null 并由上层继续回退；同时提供远端删除动作的执行能力。
 */

import type {
	ProviderFileDeleteAction,
	ProviderFileUploadInput,
	ProviderFileUploadResult,
	ProviderFileUploader,
} from './types';
import {
	anthropicCredential,
	anthropicRequest,
	openAiRequest,
	parseAnthropicFile,
	parseOpenAiFile,
	readJson,
	resolveProviderFileProvider,
	type UploadRequestSpec,
} from './providerFilesRequest';
import { withTimeoutSignal } from './timeout';

export { resolveProviderFileProvider } from './providerFilesRequest';

/** 缺省上传超时（毫秒） */
const DEFAULT_TIMEOUT_MS = 30_000;

/** 缺省重试间隔（毫秒） */
const DEFAULT_RETRY_DELAY_MS = 250;

/** 缺省最大重试次数（有界：仅临时失败重试一次） */
const DEFAULT_MAX_RETRIES = 1;

/** provider 文件上传器构造入参 */
export interface ProviderFileUploaderOptions {
	/** 请求实现（缺省 globalThis.fetch） */
	fetchImpl?: typeof globalThis.fetch;
	/** 单次请求超时（毫秒） */
	timeoutMs?: number;
	/** 重试间隔（毫秒） */
	retryDelayMs?: number;
	/** 最大重试次数（0 表示不重试） */
	maxRetries?: number;
}

/** 临时失败判定（网络异常/限流/服务端错误可重试一次） */
function isRetryableStatus(status: number): boolean {
	return status === 429 || status >= 500;
}

/** 可中止的等待（中止时返回 false） */
function waitDelay(ms: number, signal?: AbortSignal): Promise<boolean> {
	if (ms <= 0) {
		return Promise.resolve(!signal?.aborted);
	}
	return new Promise<boolean>((resolve) => {
		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', onAbort);
			resolve(true);
		}, ms);
		const onAbort = (): void => {
			clearTimeout(timer);
			resolve(false);
		};
		signal?.addEventListener('abort', onAbort, { once: true });
	});
}

/** 释放响应体（状态码已足够时优先释放连接） */
async function cancelBody(response: Response): Promise<void> {
	try {
		await response.body?.cancel();
	} catch {
		/* 状态码已足够，释放失败不影响结论 */
	}
}

/** 默认 provider 文件上传器 */
export function createProviderFileUploader(
	options?: ProviderFileUploaderOptions,
): ProviderFileUploader {
	const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
	const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const retryDelayMs = options?.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
	const maxRetries = Math.max(0, options?.maxRetries ?? DEFAULT_MAX_RETRIES);
	return {
		async upload(input: ProviderFileUploadInput): Promise<ProviderFileUploadResult | null> {
			const provider = resolveProviderFileProvider(input.provider);
			if (!provider) {
				return null;
			}
			const request: UploadRequestSpec =
				provider === 'openai'
					? openAiRequest(input)
					: anthropicRequest(input);
			for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
				if (input.signal?.aborted) {
					return null;
				}
				let response: Response;
				try {
					response = await withTimeoutSignal(
						timeoutMs,
						(signal) => fetchImpl(request.url, { ...request.init, signal }),
						input.signal,
					);
				} catch {
					if (input.signal?.aborted) {
						return null;
					}
					if (attempt >= maxRetries) {
						return null;
					}
					if (!(await waitDelay(retryDelayMs, input.signal))) {
						return null;
					}
					continue;
				}
				if (!response.ok) {
					const retryable = isRetryableStatus(response.status);
					await cancelBody(response);
					if (!retryable || attempt >= maxRetries) {
						return null;
					}
					if (!(await waitDelay(retryDelayMs, input.signal))) {
						return null;
					}
					continue;
				}
				const payload = await readJson(response);
				return provider === 'openai'
					? parseOpenAiFile(payload, input.provider.baseUrl, input.provider.apiKey)
					: parseAnthropicFile(
							payload,
							input.provider.baseUrl,
							anthropicCredential(input.provider),
						);
			}
			return null;
		},
		async delete(
			action: ProviderFileDeleteAction,
			signal?: AbortSignal,
		): Promise<boolean> {
			if (signal?.aborted) {
				return false;
			}
			try {
				const response = await withTimeoutSignal(
					timeoutMs,
					(nextSignal) =>
						fetchImpl(action.url, {
							method: action.method,
							headers: action.headers,
							signal: nextSignal,
						}),
					signal,
				);
				if (!response.ok) {
					await cancelBody(response);
					return false;
				}
				await cancelBody(response);
				return true;
			} catch {
				return false;
			}
		},
	};
}
