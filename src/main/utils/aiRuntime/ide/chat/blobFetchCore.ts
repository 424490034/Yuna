/**
 * blobFetchCore — lazy fetcher 与失败回退、发送路径引用还原（WS-AB AB4/AB6）。
 *
 * 职责：
 * - AB4 lazy fetcher：发送时按 `blob://<sha256>` 引用从 registry 取回真实内容；
 *   取回失败优先回退调用方仍持有的 inline base64，无兜底时抛可操作错误（不静默）。
 * - AB6 发送路径装配：provider 请求前把消息序列中三类位置（user 图片 part、
 *   assistant 图片 file part、tool-result content media 块）里的引用还原为内容块；
 *   无引用时原样返回同一数组（结构共享，字节不变）。
 */

import type { ModelMessage } from 'ai';

import { parseBlobRef } from './attachmentRefTextCore';
import type { BlobRegistry } from './blobRegistryCore';

/** 内容解析来源（观测用） */
export type BlobFetchSource = 'blob' | 'inline' | 'inline-fallback';

/** 内容解析结果 */
export interface ImageSourceData {
	/** base64 内容（data URL 原文透传时保持原样） */
	base64: string;
	/** MIME 类型（透传时沿用入参） */
	mediaType: string;
	/** 内容来源 */
	from: BlobFetchSource;
}

/** blob 引用取回失败（可操作错误：携带哈希与处置指引，禁止静默吞掉） */
export class BlobFetchError extends Error {
	constructor(hash: string) {
		super(
			`图片引用内容不可用（blob ${hash.slice(0, 8)}…）：引用内容已被清理或丢失。` +
				'可重新附加该图片后继续；或延长设置中的引用保留时长（blob.ttlHours）后重试。',
		);
		this.name = 'BlobFetchError';
	}
}

/** 单点解析入参 */
export interface ResolveImageSourceDataInput {
	/** blob 存储 */
	registry: BlobRegistry;
	/** 待解析数据：blob 引用 / data URL / 裸 base64 */
	data: string;
	/** 声明 MIME 类型（可空） */
	mimeType?: string;
	/** 调用方仍持有的 inline 兜底（取回失败时使用；缺省无兜底） */
	inlineFallback?: string;
}

/**
 * 单点解析：blob 引用 → 真实 base64；非引用原样透传。
 * 取回成功即续期（活跃引用）。
 * @returns 解析结果
 * @throws BlobFetchError 取回失败且无 inline 兜底
 */
export function resolveImageSourceData(input: ResolveImageSourceDataInput): ImageSourceData {
	const { registry, data } = input;
	const mimeType = input.mimeType ?? '';
	const hash = parseBlobRef(data);
	if (!hash) {
		return { base64: data, mediaType: mimeType, from: 'inline' };
	}
	const bytes = registry.get(hash);
	if (bytes) {
		// info 活跃引用续期：发送路径命中即延长保留窗口
		registry.touch(hash);
		return { base64: bytes.toString('base64'), mediaType: mimeType, from: 'blob' };
	}
	if (input.inlineFallback) {
		return { base64: input.inlineFallback, mediaType: mimeType, from: 'inline-fallback' };
	}
	throw new BlobFetchError(hash);
}

/** data URL 组装 */
export function makeDataUrl(base64: string, mediaType: string): string {
	return `data:${mediaType || 'image/png'};base64,${base64}`;
}

/** 装配入参 */
export interface ResolveBlobRefsInMessagesInput {
	/** blob 存储 */
	registry: BlobRegistry;
	/** 解析失败的 inline 兜底提供器（按引用查询；缺省无兜底） */
	inlineFallbackOf?: (ref: string) => string | undefined;
}

/** 判定字符串是否为 data URL 或 http 地址（非 base64 载荷） */
function isExternalAddress(value: string): boolean {
	return /^(data:|https?:\/\/)/i.test(value);
}

/** 单条解析结果（changed 标记驱动结构共享） */
interface PartResolution<T> {
	/** 解析后的 part（未变化时为原引用） */
	part: T;
	/** 是否发生了解析替换 */
	changed: boolean;
}

/**
 * 解析 user/assistant 内容分片中的图片引用：
 * user `{type:'image', image}` → 真实 data URL；assistant `{type:'file', data}`（图片）→ 真实 data URL。
 * 解析失败且无兜底时降级为占位文本块（不把引用串发给 provider）。
 */
function resolveImageLikePart(
	part: Record<string, unknown>,
	role: 'user' | 'assistant',
	options: ResolveBlobRefsInMessagesInput & { registry: BlobRegistry },
): PartResolution<Record<string, unknown>> {
	const raw = role === 'user' ? part.image : part.data;
	if (typeof raw !== 'string' || !parseBlobRef(raw)) {
		return { part, changed: false };
	}
	const mediaType = typeof part.mediaType === 'string' ? part.mediaType : 'image/png';
	try {
		const result = resolveImageSourceData({
			registry: options.registry,
			data: raw,
			mimeType: mediaType,
			...(options.inlineFallbackOf ? { inlineFallback: options.inlineFallbackOf(raw) } : {}),
		});
		if (isExternalAddress(result.base64)) {
			return { part: { ...part, [role === 'user' ? 'image' : 'data']: result.base64 }, changed: true };
		}
		const next = { ...part, [role === 'user' ? 'image' : 'data']: makeDataUrl(result.base64, result.mediaType) };
		return { part: next, changed: true };
	} catch {
		// info 不可恢复：占位文本块声明过期，禁止把引用串当图片载荷发出
		return { part: { type: 'text', text: `[图片内容已过期或丢失（${raw.slice(7, 15)}…），请重新附加该图片]` }, changed: true };
	}
}

/** 解析 tool-result content media 块中的引用（解析失败降级占位文本块） */
function resolveMediaValue(
	value: Array<Record<string, unknown>>,
	options: ResolveBlobRefsInMessagesInput & { registry: BlobRegistry },
): Array<Record<string, unknown>> | null {
	let changed = false;
	const next = value.map((block) => {
		if (block.type !== 'media' || typeof block.data !== 'string' || !parseBlobRef(block.data)) {
			return block;
		}
		const mediaType = typeof block.mediaType === 'string' ? block.mediaType : 'image/png';
		try {
			const result = resolveImageSourceData({
				registry: options.registry,
				data: block.data,
				mimeType: mediaType,
				...(options.inlineFallbackOf ? { inlineFallback: options.inlineFallbackOf(block.data) } : {}),
			});
			changed = true;
			return { ...block, data: result.base64 };
		} catch {
			changed = true;
			return { type: 'text', text: `[图片内容已过期或丢失（${block.data.slice(7, 15)}…）]` };
		}
	});
	return changed ? next : null;
}

/**
 * 发送路径装配：还原消息序列中的 blob 引用为真实内容块（WS-AB AB6）。
 * 覆盖三类位置：user 图片 part / assistant 图片 file part / tool-result content media 块。
 * @param messages 发往 provider 的消息序列
 * @param options registry 与兜底提供器
 * @returns 无引用时原样返回同一数组；有还原时返回新数组
 */
export function resolveBlobRefsInMessages(
	messages: readonly ModelMessage[],
	options: ResolveBlobRefsInMessagesInput & { registry: BlobRegistry },
): ModelMessage[] {
	let changed = false;
	const out = messages.map((message) => {
		if (typeof message.content === 'string' || !Array.isArray(message.content)) {
			return message;
		}
		if (message.role === 'tool') {
			let toolChanged = false;
			const parts = (message.content as unknown[]).map((rawPart) => {
				const part = rawPart as Record<string, unknown>;
				const output = part.output as { type?: unknown; value?: unknown } | undefined;
				if (
					part.type !== 'tool-result' ||
					!output ||
					output.type !== 'content' ||
					!Array.isArray(output.value)
				) {
					return rawPart;
				}
				const resolvedValue = resolveMediaValue(
					output.value as Array<Record<string, unknown>>,
					options,
				);
				if (!resolvedValue) {
					return rawPart;
				}
				toolChanged = true;
				return { ...part, output: { ...output, value: resolvedValue } };
			});
			if (!toolChanged) {
				return message;
			}
			changed = true;
			return { ...message, content: parts } as ModelMessage;
		}
		if (message.role !== 'user' && message.role !== 'assistant') {
			return message;
		}
		let roleChanged = false;
		const parts = (message.content as unknown[]).map((rawPart) => {
			if (!rawPart || typeof rawPart !== 'object') {
				return rawPart;
			}
			const part = rawPart as Record<string, unknown>;
			const isImagePart = part.type === 'image' && message.role === 'user';
			const isFileImagePart = part.type === 'file' && message.role === 'assistant';
			if (!isImagePart && !isFileImagePart) {
				return rawPart;
			}
			const resolved = resolveImageLikePart(part, message.role, options);
			if (!resolved.changed) {
				return rawPart;
			}
			roleChanged = true;
			return resolved.part;
		});
		if (!roleChanged) {
			return message;
		}
		changed = true;
		return { ...message, content: parts } as ModelMessage;
	});
	return changed ? out : (messages as ModelMessage[]);
}
