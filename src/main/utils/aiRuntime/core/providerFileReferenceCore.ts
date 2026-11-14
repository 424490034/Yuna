/**
 * providerFileReferenceCore — provider 原生文件引用的请求体改写（纯逻辑）。
 *
 * 职责：
 * - 用保留的占位 URL（`.invalid` 域名）在消息 part 中承载 provider 文件引用；
 * - 在真正发出 HTTP 请求前，把占位 URL 改写为各协议的原生文件引用形态
 *   （OpenAI Responses 的 `input_image.file_id`、Anthropic 的 `image.source.file_id`）；
 * - 未包含占位 URL 的请求体零改动直通，避免影响既有链路。
 */

/** 占位 URL 主机（保留域名，永远不会被真实访问） */
export const PROVIDER_FILE_MARKER_HOST = 'yuna-blob-file.invalid';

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

/**
 * 包装 fetch：请求体包含 provider 文件占位 URL 时改写后再发出。
 * @param base 底层 fetch
 * @returns 带占位 URL 改写的 fetch
 */
export function createProviderFileReferenceFetch(
	base: ProviderFileFetchLike,
): ProviderFileFetchLike {
	return async (input, init) => {
		const body = init?.body;
		if (typeof body !== 'string' || !body.includes(PROVIDER_FILE_MARKER_HOST)) {
			return base(input, init);
		}
		const rewritten = rewriteProviderFileRequestBody(body);
		if (!rewritten.changed) {
			return base(input, init);
		}
		const nextInit: RequestInit = { ...init, body: rewritten.body };
		if (rewritten.needsAnthropicFilesBeta) {
			nextInit.headers = withAnthropicFilesBeta(init?.headers);
		}
		return base(input, nextInit);
	};
}
