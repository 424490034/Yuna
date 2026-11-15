/**
 * blobBroker/provider-files — 模型 provider 原生文件上传（OpenAI / Anthropic Files API）。
 *
 * 职责：使用本轮模型解析出的凭证与 base URL 上传图片，返回远端 file id；
 * 仅对官方端点启用（避免把凭证发往任意兼容代理），失败返回 null 并由上层继续回退。
 */

import type {
	BlobBrokerProviderContext,
	BlobBrokerProviderFileProvider,
	ProviderFileUploadInput,
	ProviderFileUploadResult,
	ProviderFileUploader,
} from './types';
import { filenameForHash, hashImageBytes } from './media';
import { withTimeoutSignal } from './timeout';

/** 缺省上传超时（毫秒） */
const DEFAULT_TIMEOUT_MS = 30_000;

/** OpenAI 官方文件接口路径 */
const OPENAI_FILES_PATH = '/files';

/** Anthropic 官方文件接口路径 */
const ANTHROPIC_FILES_PATH = '/files';

/** Anthropic Files API beta 标记 */
const ANTHROPIC_FILES_BETA = 'files-api-2025-04-14';

/** 判断端点是否为官方 OpenAI（https + api.openai.com） */
function isOfficialOpenAi(baseUrl: string): boolean {
	try {
		const url = new URL(baseUrl);
		return (
			url.protocol === 'https:' &&
			url.hostname === 'api.openai.com' &&
			url.port === '' &&
			url.username === '' &&
			url.password === ''
		);
	} catch {
		return false;
	}
}

/** 判断端点是否为官方 Anthropic（https + api.anthropic.com） */
function isOfficialAnthropic(baseUrl: string): boolean {
	try {
		const url = new URL(baseUrl);
		return (
			url.protocol === 'https:' &&
			url.hostname === 'api.anthropic.com' &&
			url.port === '' &&
			url.username === '' &&
			url.password === ''
		);
	} catch {
		return false;
	}
}

/** 解析本轮可用的 provider 文件提供方（不可用返回 null） */
export function resolveProviderFileProvider(
	provider: BlobBrokerProviderContext,
): BlobBrokerProviderFileProvider | null {
	if (
		provider.apiProtocol === 'openai-responses' &&
		isOfficialOpenAi(provider.baseUrl)
	) {
		return 'openai';
	}
	if (
		provider.apiProtocol === 'anthropic-messages' &&
		isOfficialAnthropic(provider.baseUrl)
	) {
		return 'anthropic';
	}
	return null;
}

/** 读取 JSON 响应（失败返回 null） */
async function readJson(response: Response): Promise<unknown> {
	try {
		return (await response.json()) as unknown;
	} catch {
		return null;
	}
}

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 由 base URL 组装 Files API 地址（已含 /v1 时不重复拼接） */
function filesUrl(baseUrl: string, path: string): string {
	const trimmed = baseUrl.replace(/\/+$/, '');
	return /\/v1$/i.test(trimmed) ? `${trimmed}${path}` : `${trimmed}/v1${path}`;
}

/** 生成上传文件名（优先内容哈希，保证幂等可读） */
function uploadFilename(input: ProviderFileUploadInput): string {
	const base = filenameForHash(hashImageBytes(input.bytes), input.mimeType);
	return input.filename.trim() || base;
}

/** 解析 OpenAI Files API 响应 */
function parseOpenAiFile(payload: unknown): ProviderFileUploadResult | null {
	if (!isRecord(payload)) {
		return null;
	}
	const id = payload.id;
	const bytes = payload.bytes;
	const status = payload.status;
	if (typeof id !== 'string' || id.trim().length === 0) {
		return null;
	}
	if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 0) {
		return null;
	}
	if (status !== 'uploaded' && status !== 'processed') {
		return null;
	}
	return { provider: 'openai', fileId: id, bytes };
}

/** 解析 Anthropic Files API 响应 */
function parseAnthropicFile(
	payload: unknown,
): ProviderFileUploadResult | null {
	if (!isRecord(payload)) {
		return null;
	}
	const id = payload.id;
	const size = payload.size_bytes;
	if (typeof id !== 'string' || id.trim().length === 0) {
		return null;
	}
	if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) {
		return null;
	}
	const expiresAtRaw = payload.expires_at;
	const expiresAt =
		typeof expiresAtRaw === 'string' ? Date.parse(expiresAtRaw) : NaN;
	return {
		provider: 'anthropic',
		fileId: id,
		bytes: size,
		...(Number.isFinite(expiresAt) ? { expiresAt } : {}),
	};
}

/** 构造请求地址与初始化参数 */
interface UploadRequestSpec {
	/** 上传地址 */
	url: string;
	/** fetch 初始化参数 */
	init: RequestInit;
}

/** 构造 OpenAI Files API 请求 */
function openAiRequest(input: ProviderFileUploadInput): UploadRequestSpec {
	const base = input.provider.baseUrl.replace(/\/+$/, '');
	const form = new FormData();
	form.append('purpose', 'vision');
	form.append(
		'file',
		new Blob([new Uint8Array(input.bytes)], { type: input.mimeType }),
		uploadFilename(input),
	);
	return {
		url: filesUrl(base, OPENAI_FILES_PATH),
		init: {
			method: 'POST',
			headers: { Authorization: `Bearer ${input.provider.apiKey}` },
			body: form,
		},
	};
}

/** 构造 Anthropic Files API 请求（OAuth 走 Bearer，API Key 走 x-api-key） */
function anthropicRequest(input: ProviderFileUploadInput): UploadRequestSpec {
	const base = input.provider.baseUrl.replace(/\/+$/, '');
	const credential =
		input.provider.oauthAccessToken?.trim() ||
		input.provider.apiKey.trim();
	const headers: Record<string, string> = {
		'anthropic-version': '2023-06-01',
		'anthropic-beta': ANTHROPIC_FILES_BETA,
	};
	if (credential.startsWith('sk-ant-oat')) {
		headers.Authorization = `Bearer ${credential}`;
	} else {
		headers['x-api-key'] = credential;
	}
	const form = new FormData();
	form.append(
		'file',
		new Blob([new Uint8Array(input.bytes)], { type: input.mimeType }),
		uploadFilename(input),
	);
	return {
		url: filesUrl(base, ANTHROPIC_FILES_PATH),
		init: {
			method: 'POST',
			headers,
			body: form,
		},
	};
}

/** 默认 provider 文件上传器 */
export function createProviderFileUploader(options?: {
	fetchImpl?: typeof globalThis.fetch;
	timeoutMs?: number;
}): ProviderFileUploader {
	const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
	const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	return {
		async upload(input) {
			const provider = resolveProviderFileProvider(input.provider);
			if (!provider) {
				return null;
			}
			if (input.signal?.aborted) {
				return null;
			}
			const request =
				provider === 'openai'
					? openAiRequest(input)
					: anthropicRequest(input);
			let response: Response;
			try {
				response = await withTimeoutSignal(
					timeoutMs,
					(signal) => fetchImpl(request.url, { ...request.init, signal }),
					input.signal,
				);
			} catch {
				return null;
			}
			if (!response.ok) {
				try {
					await response.body?.cancel();
				} catch {
					/* 状态码已足够，响应释放失败不影响结论 */
				}
				return null;
			}
			const payload = await readJson(response);
			return provider === 'openai'
				? parseOpenAiFile(payload)
				: parseAnthropicFile(payload);
		},
	};
}
