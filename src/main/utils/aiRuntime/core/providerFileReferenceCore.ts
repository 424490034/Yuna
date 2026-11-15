/**
 * providerFileReferenceCore — provider 原生文件引用的请求体改写（纯逻辑）。
 *
 * 职责：
 * - 用保留的占位 URL（`.invalid` 域名）在消息 part 中承载 provider 文件引用；
 * - 在真正发出 HTTP 请求前，把占位 URL 改写为各协议的原生文件引用形态
 *   （OpenAI Responses 的 `input_image.file_id`、Anthropic 的 `image.source.file_id`）；
 * - 未包含占位 URL 的请求体零改动直通，避免影响既有链路。
 */

import {
	hasProviderInlineReferences,
	lookupProviderInlineReference,
	textContainsProviderInlineReference,
	type ProviderInlineImage,
} from './providerFileInlineRegistry';
import {
	isProviderRemoteReferenceUnsupported,
	markProviderRemoteReferenceUnsupported,
	providerRemoteReferenceKey,
} from './providerRemoteReferenceSupport';

/** 占位 URL 主机（保留域名，永远不会被真实访问） */
export const PROVIDER_FILE_MARKER_HOST = 'yuna-blob-file.invalid';

/** 可直接判定为远端引用拒绝的 HTTP 状态码（400 需另看响应体关键词） */
const REMOTE_REFERENCE_REJECTION_STATUSES = new Set([404, 415, 422]);

/** 响应体中的「不支持」表述 */
const UNSUPPORTED_TEXT_PATTERN =
	/(unsupported|not\s+supported|does\s+not\s+support|not\s+allowed|invalid|不支持)/i;

/** 响应体中的图片引用相关关键词 */
const IMAGE_REFERENCE_TEXT_PATTERN = /(image|vision|url|file)/i;

/** 引用回退链标记（嵌套包装时只允许最外层重试一次，避免重复发送） */
const PROVIDER_REFERENCE_CHAIN_FLAG = Symbol('providerFileReferenceChain');

/** 带引用回退链标记的请求初始化参数 */
type ProviderReferenceInit = RequestInit & {
	[PROVIDER_REFERENCE_CHAIN_FLAG]?: true;
};

/** Anthropic Files API beta 头 */
export const ANTHROPIC_FILES_BETA = 'files-api-2025-04-14';

/** provider 文件引用提供方 */
export type ProviderFileMarkerProvider = 'openai' | 'anthropic';

/** 占位 URL 解析结果 */
export interface ParsedProviderFileMarker {
	/** 提供方 */
	provider: ProviderFileMarkerProvider;
	/** 远端文件 id */
	fileId: string;
}

/** 请求体改写结果 */
export interface ProviderFileBodyRewriteResult {
	/** 改写后的请求体（未变化时与原值相同） */
	body: string;
	/** 是否发生改写 */
	changed: boolean;
	/** 是否需要追加 Anthropic Files beta 头 */
	needsAnthropicFilesBeta: boolean;
}

/** fetch 兼容签名 */
export type ProviderFileFetchLike = (
	input: string | URL | Request,
	init?: RequestInit,
) => Promise<Response>;

/** 构造 provider 文件占位 URL */
export function makeProviderFileMarker(
	provider: ProviderFileMarkerProvider,
	fileId: string,
): string {
	return `https://${PROVIDER_FILE_MARKER_HOST}/${provider}/${encodeURIComponent(fileId)}`;
}

/** 从字符串解析占位 URL（非占位地址返回 null） */
export function parseProviderFileMarker(
	value: unknown,
): ParsedProviderFileMarker | null {
	if (typeof value !== 'string') {
		return null;
	}
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return null;
	}
	if (url.protocol !== 'https:' || url.hostname !== PROVIDER_FILE_MARKER_HOST) {
		return null;
	}
	const segments = url.pathname.split('/').filter(Boolean);
	if (segments.length < 2) {
		return null;
	}
	const provider = segments[0];
	if (provider !== 'openai' && provider !== 'anthropic') {
		return null;
	}
	try {
		return {
			provider,
			fileId: decodeURIComponent(segments.slice(1).join('/')),
		};
	} catch {
		return null;
	}
}

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 改写单个节点（返回原引用表示未变化） */
function rewriteNode(
	value: unknown,
	state: { changed: boolean; needsAnthropicFilesBeta: boolean },
): unknown {
	if (Array.isArray(value)) {
		let changed = false;
		const next = value.map((item) => {
			const rewritten = rewriteNode(item, state);
			if (rewritten !== item) {
				changed = true;
			}
			return rewritten;
		});
		return changed ? next : value;
	}
	if (!isRecord(value)) {
		return value;
	}

	let result: Record<string, unknown> = value;
	let copied = false;
	const ensureCopy = (): void => {
		if (!copied) {
			result = { ...result };
			copied = true;
		}
	};

	if (value.type === 'input_image') {
		const rawUrl = isRecord(value.image_url)
			? value.image_url.url
			: value.image_url;
		const marker = parseProviderFileMarker(rawUrl);
		if (marker) {
			ensureCopy();
			delete result.image_url;
			result.file_id = marker.fileId;
			if (marker.provider === 'anthropic') {
				state.needsAnthropicFilesBeta = true;
			}
			state.changed = true;
		}
	} else if (value.type === 'image' && isRecord(value.source)) {
		const marker = parseProviderFileMarker(value.source.url);
		if (marker && value.source.type === 'url') {
			ensureCopy();
			result.source = { type: 'file', file_id: marker.fileId };
			if (marker.provider === 'anthropic') {
				state.needsAnthropicFilesBeta = true;
			}
			state.changed = true;
		}
	}

	for (const key of Object.keys(result)) {
		const rewritten = rewriteNode(result[key], state);
		if (rewritten !== result[key]) {
			ensureCopy();
			result[key] = rewritten;
		}
	}
	return copied ? result : value;
}

/**
 * 把请求体中的 provider 文件占位 URL 改写为原生文件引用。
 * @param body HTTP 请求体（JSON 字符串）
 * @returns 改写结果；非 JSON 或未命中占位地址时原样返回
 */
export function rewriteProviderFileRequestBody(
	body: string,
): ProviderFileBodyRewriteResult {
	if (!body.includes(PROVIDER_FILE_MARKER_HOST)) {
		return { body, changed: false, needsAnthropicFilesBeta: false };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(body) as unknown;
	} catch {
		return { body, changed: false, needsAnthropicFilesBeta: false };
	}
	const state = { changed: false, needsAnthropicFilesBeta: false };
	const rewritten = rewriteNode(parsed, state);
	if (!state.changed) {
		return { body, changed: false, needsAnthropicFilesBeta: false };
	}
	return {
		body: JSON.stringify(rewritten),
		changed: true,
		needsAnthropicFilesBeta: state.needsAnthropicFilesBeta,
	};
}

/** 向 headers 追加 Anthropic Files beta（保留既有 beta 值） */
function withAnthropicFilesBeta(
	headers: RequestInit['headers'],
): RequestInit['headers'] {
	if (!headers) {
		return { 'anthropic-beta': ANTHROPIC_FILES_BETA };
	}
	if (headers instanceof Headers) {
		const copy = new Headers(headers);
		const existing = copy.get('anthropic-beta');
		if (!existing) {
			copy.set('anthropic-beta', ANTHROPIC_FILES_BETA);
		} else if (!existing.split(',').map((v) => v.trim()).includes(ANTHROPIC_FILES_BETA)) {
			copy.set('anthropic-beta', `${existing},${ANTHROPIC_FILES_BETA}`);
		}
		return copy;
	}
	if (Array.isArray(headers)) {
		const hasBeta = headers.some(
			([name]) => name.toLowerCase() === 'anthropic-beta',
		);
		if (hasBeta) {
			return headers.map(([name, value]) =>
				name.toLowerCase() === 'anthropic-beta'
					? [name, `${value},${ANTHROPIC_FILES_BETA}`]
					: [name, value],
			);
		}
		return [...headers, ['anthropic-beta', ANTHROPIC_FILES_BETA]];
	}
	const existingKey = Object.keys(headers).find(
		(name) => name.toLowerCase() === 'anthropic-beta',
	);
	if (!existingKey) {
		return { ...headers, 'anthropic-beta': ANTHROPIC_FILES_BETA };
	}
	const existing = String(headers[existingKey]);
	if (existing.split(',').map((v) => v.trim()).includes(ANTHROPIC_FILES_BETA)) {
		return headers;
	}
	return { ...headers, [existingKey]: `${existing},${ANTHROPIC_FILES_BETA}` };
}

/** 由占位 URL 的 file id 反查内联图片 */
function inlineForFileId(fileId: string): ProviderInlineImage | undefined {
	return (
		lookupProviderInlineReference(makeProviderFileMarker('openai', fileId)) ??
		lookupProviderInlineReference(makeProviderFileMarker('anthropic', fileId))
	);
}

/** 构造 Anthropic 内联 base64 source */
function anthropicBase64Source(
	image: ProviderInlineImage,
): Record<string, unknown> {
	return { type: 'base64', media_type: image.mimeType, data: image.base64 };
}

/** 还原单个节点中的远端图片引用（返回原引用表示未变化） */
function restoreNode(
	value: unknown,
	state: { changed: boolean },
): unknown {
	if (Array.isArray(value)) {
		let changed = false;
		const next = value.map((item) => {
			const restored = restoreNode(item, state);
			if (restored !== item) {
				changed = true;
			}
			return restored;
		});
		return changed ? next : value;
	}
	if (!isRecord(value)) {
		return value;
	}

	let result: Record<string, unknown> = value;
	let copied = false;
	const ensureCopy = (): void => {
		if (!copied) {
			result = { ...result };
			copied = true;
		}
	};

	if (value.type === 'input_image') {
		if (typeof value.file_id === 'string') {
			const inline = inlineForFileId(value.file_id);
			if (inline) {
				ensureCopy();
				delete result.file_id;
				result.image_url = inline.dataUrl;
				state.changed = true;
			}
		}
	} else if (value.type === 'image' && isRecord(value.source)) {
		const source = value.source;
		if (source.type === 'file' && typeof source.file_id === 'string') {
			const inline = inlineForFileId(source.file_id);
			if (inline) {
				ensureCopy();
				result.source = anthropicBase64Source(inline);
				state.changed = true;
			}
		} else if (source.type === 'url' && typeof source.url === 'string') {
			const inline = lookupProviderInlineReference(source.url);
			if (inline) {
				ensureCopy();
				result.source = anthropicBase64Source(inline);
				state.changed = true;
			}
		}
	} else if (value.type === 'image-url' && typeof value.url === 'string') {
		const inline = lookupProviderInlineReference(value.url);
		if (inline) {
			ensureCopy();
			result.url = inline.dataUrl;
			state.changed = true;
		}
	}

	// info Gemini 文件引用：fileData/file_data 命中内联映射时还原为 inlineData/inline_data
	for (const key of ['fileData', 'file_data'] as const) {
		const fileData = result[key];
		if (!isRecord(fileData)) {
			continue;
		}
		const uri =
			typeof fileData.fileUri === 'string'
				? fileData.fileUri
				: typeof fileData.file_uri === 'string'
					? fileData.file_uri
					: '';
		const inline = uri ? lookupProviderInlineReference(uri) : undefined;
		if (!inline) {
			continue;
		}
		ensureCopy();
		delete result[key];
		if (key === 'fileData') {
			result.inlineData = { mimeType: inline.mimeType, data: inline.base64 };
		} else {
			result.inline_data = {
				mime_type: inline.mimeType,
				data: inline.base64,
			};
		}
		state.changed = true;
	}

	// info OpenAI 兼容 images：image_url 可能是字符串或 { url } 对象
	const imageUrl = result.image_url;
	if (typeof imageUrl === 'string') {
		const inline = lookupProviderInlineReference(imageUrl);
		if (inline) {
			ensureCopy();
			result.image_url = inline.dataUrl;
			state.changed = true;
		}
	} else if (isRecord(imageUrl) && typeof imageUrl.url === 'string') {
		const inline = lookupProviderInlineReference(imageUrl.url);
		if (inline) {
			ensureCopy();
			result.image_url = { ...imageUrl, url: inline.dataUrl };
			state.changed = true;
		}
	}

	for (const key of Object.keys(result)) {
		const restored = restoreNode(result[key], state);
		if (restored !== result[key]) {
			ensureCopy();
			result[key] = restored;
		}
	}
	return copied ? result : value;
}

/**
 * 把请求体中的远端图片引用精确还原为内联 base64。
 * @param body HTTP 请求体（JSON 字符串，仍含占位 URL 或 URL 引用）
 * @returns 还原结果；无命中映射时原样返回
 */
export function restoreProviderInlineRequestBody(
	body: string,
): ProviderFileBodyRewriteResult {
	let parsed: unknown;
	try {
		parsed = JSON.parse(body) as unknown;
	} catch {
		return { body, changed: false, needsAnthropicFilesBeta: false };
	}
	const state = { changed: false };
	const restored = restoreNode(parsed, state);
	if (!state.changed) {
		return { body, changed: false, needsAnthropicFilesBeta: false };
	}
	return {
		body: JSON.stringify(restored),
		changed: true,
		needsAnthropicFilesBeta: false,
	};
}

/** fetch 包装选项 */
export interface ProviderFileReferenceFetchOptions {
	/** 厂商标识（与 blobBroker 侧使用同一口径构造 provider 键） */
	providerVendorId?: string;
	/** 本轮是否已产出任何流式增量（返回 true 时禁止回退重发） */
	hasProducedStreamDelta?: () => boolean;
}

/** 读取请求地址文本（Request 取 url） */
function requestUrlOf(input: string | URL | Request): string {
	if (typeof input === 'string') {
		return input;
	}
	if (input instanceof URL) {
		return input.toString();
	}
	return input.url;
}

/** 请求体是否可能包含远端图片引用（避免纯文本请求进入解析） */
function hasCandidateRemoteReference(body: string): boolean {
	if (body.includes(PROVIDER_FILE_MARKER_HOST)) {
		return true;
	}
	if (!hasProviderInlineReferences()) {
		return false;
	}
	if (!IMAGE_REFERENCE_TEXT_PATTERN.test(body)) {
		return false;
	}
	return textContainsProviderInlineReference(body);
}

/**
 * 判断响应是否为「provider 拒绝远端图片引用」。
 * 404/415/422 可直接判定；400 及其他 4xx 必须命中「图片类关键词 + 不支持表述」，
 * 避免把超窗、参数错误等普通 400 误判成图片引用拒绝而重复发送请求。
 */
async function isRemoteReferenceRejection(
	response: Response,
): Promise<boolean> {
	if (REMOTE_REFERENCE_REJECTION_STATUSES.has(response.status)) {
		return true;
	}
	if (response.ok || response.status < 400 || response.status >= 500) {
		return false;
	}
	if (typeof response.clone !== 'function') {
		return false;
	}
	let text = '';
	try {
		text = await response.clone().text();
	} catch {
		return false;
	}
	return (
		UNSUPPORTED_TEXT_PATTERN.test(text) &&
		IMAGE_REFERENCE_TEXT_PATTERN.test(text)
	);
}

/**
 * 包装 fetch：请求体包含 provider 文件占位 URL 时改写后再发出；
 * provider 明确拒绝远端引用且本轮未产出流式增量时还原内联 base64 重发一次，
 * 重发成功即登记「该 provider 不支持远端引用」，后续直接跳过改写。
 * @param base 底层 fetch
 * @param options 厂商标识与流式增量判定
 * @returns 带占位 URL 改写与内联回退的 fetch
 */
export function createProviderFileReferenceFetch(
	base: ProviderFileFetchLike,
	options?: ProviderFileReferenceFetchOptions,
): ProviderFileFetchLike {
	return async (input, init) => {
		// info 嵌套包装（引用层套引用层）时只由最外层负责一次重试，内层直接透传
		if ((init as ProviderReferenceInit | undefined)?.[PROVIDER_REFERENCE_CHAIN_FLAG] === true) {
			return base(input, init);
		}
		const body = init?.body;
		if (typeof body !== 'string' || !hasCandidateRemoteReference(body)) {
			return base(input, init);
		}
		const providerKey = providerRemoteReferenceKey(
			options?.providerVendorId ?? '',
			requestUrlOf(input),
		);
		if (isProviderRemoteReferenceUnsupported(providerKey)) {
			return base(input, init);
		}
		let requestInit = init;
		if (body.includes(PROVIDER_FILE_MARKER_HOST)) {
			const rewritten = rewriteProviderFileRequestBody(body);
			if (rewritten.changed) {
				const nextInit: RequestInit = { ...init, body: rewritten.body };
				if (rewritten.needsAnthropicFilesBeta) {
					nextInit.headers = withAnthropicFilesBeta(init?.headers);
				}
				requestInit = nextInit;
			}
		}
		// info 标记已进入引用回退链：内层包装看到标记后不再自行重试
		const ownerInit: ProviderReferenceInit = {
			...requestInit,
			[PROVIDER_REFERENCE_CHAIN_FLAG]: true,
		};
		const response = await base(input, ownerInit);
		if (options?.hasProducedStreamDelta?.() === true) {
			return response;
		}
		if (init?.signal?.aborted) {
			return response;
		}
		if (!(await isRemoteReferenceRejection(response))) {
			return response;
		}
		const restored = restoreProviderInlineRequestBody(body);
		if (!restored.changed) {
			return response;
		}
		try {
			const retryInit: ProviderReferenceInit = {
				...init,
				body: restored.body,
				[PROVIDER_REFERENCE_CHAIN_FLAG]: true,
			};
			const retryResponse = await base(input, retryInit);
			if (retryResponse.ok) {
				markProviderRemoteReferenceUnsupported(providerKey);
				return retryResponse;
			}
		} catch {
			// info 重发失败按原错误返回，避免掩盖首轮拒绝信息
		}
		return response;
	};
}
