/**
 * blobBroker/providerFilesRequest — provider 原生文件请求构造与响应解析。
 *
 * 职责：判定官方端点、组装 OpenAI / Anthropic Files API 的上传请求与删除动作，
 * 并把响应解析为统一结果；网络发送与重试由 uploader 层承担。
 */

import type {
	BlobBrokerProviderContext,
	BlobBrokerProviderFileProvider,
	ProviderFileUploadInput,
	ProviderFileUploadResult,
} from './types';
import { filenameForHash, hashImageBytes } from './media';

/** OpenAI 官方文件接口路径 */
const OPENAI_FILES_PATH = '/files';

/** Anthropic 官方文件接口路径 */
const ANTHROPIC_FILES_PATH = '/files';

/** Anthropic Files API beta 标记 */
export const ANTHROPIC_FILES_BETA = 'files-api-2025-04-14';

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

/** Anthropic 认证头（OAuth 走 Bearer，API Key 走 x-api-key） */
export function anthropicAuthHeaders(
	credential: string,
): Record<string, string> {
	const headers: Record<string, string> = {
		'anthropic-version': '2023-06-01',
		'anthropic-beta': ANTHROPIC_FILES_BETA,
	};
	if (credential.startsWith('sk-ant-oat')) {
		headers.Authorization = `Bearer ${credential}`;
	} else {
		headers['x-api-key'] = credential;
	}
	return headers;
}

/** 读取本轮 Anthropic 凭据 */
export function anthropicCredential(provider: BlobBrokerProviderContext): string {
	return provider.oauthAccessToken?.trim() || provider.apiKey.trim();
}

/** 组装文件删除动作 */
function deleteActionFor(
	baseUrl: string,
	path: string,
	fileId: string,
	headers: Record<string, string>,
): ProviderFileUploadResult['delete'] {
	return {
		url: filesUrl(baseUrl, `${path}/${encodeURIComponent(fileId)}`),
		method: 'DELETE',
		headers: { ...headers },
	};
}

/** 解析 OpenAI Files API 响应 */
export function parseOpenAiFile(
	payload: unknown,
	baseUrl: string,
	credential: string,
): ProviderFileUploadResult | null {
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
	return {
		provider: 'openai',
		fileId: id,
		bytes,
		delete: deleteActionFor(baseUrl, OPENAI_FILES_PATH, id, {
			Authorization: `Bearer ${credential}`,
		}),
	};
}

/** 解析 Anthropic Files API 响应 */
export function parseAnthropicFile(
	payload: unknown,
	baseUrl: string,
	credential: string,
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
		delete: deleteActionFor(
			baseUrl,
			ANTHROPIC_FILES_PATH,
			id,
			anthropicAuthHeaders(credential),
		),
	};
}

/** 构造请求地址与初始化参数 */
export interface UploadRequestSpec {
	/** 上传地址 */
	url: string;
	/** fetch 初始化参数 */
	init: RequestInit;
}

/** 构造 OpenAI Files API 请求 */
export function openAiRequest(input: ProviderFileUploadInput): UploadRequestSpec {
	const form = new FormData();
	form.append('purpose', 'vision');
	form.append(
		'file',
		new Blob([new Uint8Array(input.bytes)], { type: input.mimeType }),
		uploadFilename(input),
	);
	return {
		url: filesUrl(input.provider.baseUrl, OPENAI_FILES_PATH),
		init: {
			method: 'POST',
			headers: { Authorization: `Bearer ${input.provider.apiKey}` },
			body: form,
		},
	};
}

/** 构造 Anthropic Files API 请求 */
export function anthropicRequest(
	input: ProviderFileUploadInput,
): UploadRequestSpec {
	return {
		url: filesUrl(input.provider.baseUrl, ANTHROPIC_FILES_PATH),
		init: {
			method: 'POST',
			headers: anthropicAuthHeaders(anthropicCredential(input.provider)),
			body: (() => {
				const form = new FormData();
				form.append(
					'file',
					new Blob([new Uint8Array(input.bytes)], { type: input.mimeType }),
					uploadFilename(input),
				);
				return form;
			})(),
		},
	};
}

/** 读取 JSON 响应（失败返回 null） */
export async function readJson(response: Response): Promise<unknown> {
	try {
		return (await response.json()) as unknown;
	} catch {
		return null;
	}
}
