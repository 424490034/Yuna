/**
 * blobBroker/references — 出站消息图片的收集与外链改写（纯函数）。
 *
 * 覆盖三类位置：user 图片 part、assistant 图片 file part、
 * tool-result content 中的图片媒体块。改写只做结构复制，
 * 未命中引用时保留原 part 引用，保证 base64 回退零额外分配。
 */

import type { ModelMessage } from 'ai';
import { registerProviderInlineReference } from '../../../core/providerFileInlineRegistry';
import type { BlobBrokerReference, CollectedImage } from './types';
import { hashImageBytes, isImageMimeType, parseImagePayload } from './media';
import { collectToolResultImages, rewriteToolResultPart } from './references-tool';

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 从任意图片字段收集图片（数据非法返回 null） */
function collectImage(
	raw: unknown,
	declaredMime?: string,
): CollectedImage | null {
	if (typeof raw !== 'string') {
		return null;
	}
	const parsed = parseImagePayload(raw, declaredMime);
	if (!parsed) {
		return null;
	}
	return {
		hash: hashImageBytes(parsed.bytes),
		bytes: parsed.bytes,
		mimeType: parsed.mimeType,
		inlineBytes: parsed.inlineBytes,
	};
}

/**
 * 收集消息序列中的全部图片载荷（按出现顺序）。
 * @param messages 发往 provider 的消息序列
 * @returns 图片收集结果（已外链/非图片字段被忽略）
 */
export function collectMessageImages(messages: readonly ModelMessage[]): CollectedImage[] {
	const images: CollectedImage[] = [];
	for (const message of messages) {
		if (!Array.isArray(message.content)) {
			continue;
		}
		if (message.role === 'tool') {
			collectToolResultImages(message.content as unknown[], images);
			continue;
		}
		if (message.role !== 'user' && message.role !== 'assistant') {
			continue;
		}
		for (const rawPart of message.content as unknown[]) {
			const part = isRecord(rawPart) ? rawPart : null;
			if (!part) {
				continue;
			}
			if (part.type === 'image') {
				const mediaType = typeof part.mediaType === 'string' ? part.mediaType : '';
				const image = collectImage(part.image, mediaType);
				if (image) {
					images.push(image);
				}
				continue;
			}
			if (part.type === 'file' && typeof part.data === 'string') {
				const mediaType = typeof part.mediaType === 'string' ? part.mediaType : '';
				if (!isImageMimeType(mediaType)) {
					continue;
				}
				const image = collectImage(part.data, mediaType);
				if (image) {
					images.push(image);
				}
			}
		}
	}
	return images;
}

/** 引用替换文本（URL 优先，provider 文件使用占位 URL） */
function referenceValue(reference: BlobBrokerReference): string | null {
	return reference.url ?? reference.markerUrl ?? null;
}

/** 改写单个 user/assistant part */
function rewriteImagePart(
	part: Record<string, unknown>,
	role: 'user' | 'assistant',
	refByHash: ReadonlyMap<string, BlobBrokerReference>,
): Record<string, unknown> | null {
	const isUserImage = role === 'user' && part.type === 'image';
	const isAssistantFile =
		role === 'assistant' &&
		part.type === 'file' &&
		typeof part.mediaType === 'string' &&
		isImageMimeType(part.mediaType);
	if (!isUserImage && !isAssistantFile) {
		return null;
	}
	const raw = isUserImage ? part.image : part.data;
	const mediaType = typeof part.mediaType === 'string' ? part.mediaType : '';
	const image = collectImage(raw, mediaType);
	if (!image) {
		return null;
	}
	const reference = refByHash.get(image.hash);
	const value = reference ? referenceValue(reference) : null;
	if (!value) {
		return null;
	}
	// info 登记本轮引用的原始内联内容，provider 拒绝远端引用时可精确还原
	const base64 = image.bytes.toString('base64');
	registerProviderInlineReference(value, {
		dataUrl: `data:${image.mimeType};base64,${base64}`,
		mimeType: image.mimeType,
		base64,
	});
	return {
		...part,
		[isUserImage ? 'image' : 'data']: value,
		...(isUserImage ? { mediaType: image.mimeType } : {}),
	};
}

/**
 * 按内容哈希把消息中的图片改写为外链引用。
 * @param messages 发往 provider 的消息序列
 * @param refByHash 内容哈希到外链引用的映射
 * @returns 无命中时返回原数组；命中时返回新数组
 */
export function applyMessageImageReferences(
	messages: readonly ModelMessage[],
	refByHash: ReadonlyMap<string, BlobBrokerReference>,
): ModelMessage[] {
	if (refByHash.size === 0) {
		return messages as ModelMessage[];
	}
	let changed = false;
	const out = messages.map((message) => {
		if (!Array.isArray(message.content)) {
			return message;
		}
		const content = message.content as unknown[];
		if (message.role === 'tool') {
			let roleChanged = false;
			const parts = content.map((rawPart) => {
				const part = isRecord(rawPart) ? rawPart : null;
				if (!part) {
					return rawPart;
				}
				const next = rewriteToolResultPart(part, refByHash);
				if (!next) {
					return rawPart;
				}
				roleChanged = true;
				return next;
			});
			if (!roleChanged) {
				return message;
			}
			changed = true;
			return { ...message, content: parts } as ModelMessage;
		}
		if (message.role !== 'user' && message.role !== 'assistant') {
			return message;
		}
		let roleChanged = false;
		const parts = content.map((rawPart) => {
			const part = isRecord(rawPart) ? rawPart : null;
			if (!part) {
				return rawPart;
			}
			const next = rewriteImagePart(part, message.role, refByHash);
			if (!next) {
				return rawPart;
			}
			roleChanged = true;
			return next;
		});
		if (!roleChanged) {
			return message;
		}
		changed = true;
		return { ...message, content: parts } as ModelMessage;
	});
	return changed ? out : (messages as ModelMessage[]);
}
