/**
 * blobBroker/references-tool — tool-result content 中图片媒体的收集与改写。
 */

import { registerProviderInlineReference } from '../../../core/providerFileInlineRegistry';
import type { BlobBrokerReference, CollectedImage } from './types';
import { hashImageBytes, isImageMimeType, parseImagePayload } from './media';

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 从图片字段收集图片（数据非法返回 null） */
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

/** 引用替换文本（URL 优先，provider 文件使用占位 URL） */
function referenceValue(reference: BlobBrokerReference): string | null {
	return reference.url ?? reference.markerUrl ?? null;
}

/** 收集 tool-result content 中的图片 */
export function collectToolResultImages(
	content: unknown[],
	out: CollectedImage[],
): void {
	for (const rawPart of content) {
		const part = isRecord(rawPart) ? rawPart : null;
		if (!part || part.type !== 'tool-result') {
			continue;
		}
		const output = part.output;
		if (!isRecord(output) || output.type !== 'content' || !Array.isArray(output.value)) {
			continue;
		}
		for (const rawBlock of output.value) {
			const block = isRecord(rawBlock) ? rawBlock : null;
			if (!block) {
				continue;
			}
			const isMedia =
				block.type === 'media' ||
				block.type === 'file-data' ||
				block.type === 'image-data';
			if (!isMedia || typeof block.data !== 'string') {
				continue;
			}
			const mediaType = typeof block.mediaType === 'string' ? block.mediaType : '';
			if (!isImageMimeType(mediaType)) {
				continue;
			}
			const image = collectImage(block.data, mediaType);
			if (image) {
				out.push(image);
			}
		}
	}
}

/** 改写 tool-result content 中的图片媒体块 */
export function rewriteToolResultPart(
	part: Record<string, unknown>,
	refByHash: ReadonlyMap<string, BlobBrokerReference>,
): Record<string, unknown> | null {
	if (part.type !== 'tool-result') {
		return null;
	}
	const output = part.output;
	if (!isRecord(output) || output.type !== 'content' || !Array.isArray(output.value)) {
		return null;
	}
	let changed = false;
	const value = output.value.map((rawBlock) => {
		const block = isRecord(rawBlock) ? rawBlock : null;
		if (!block) {
			return rawBlock;
		}
		const isMedia =
			block.type === 'media' ||
			block.type === 'file-data' ||
			block.type === 'image-data';
		if (!isMedia || typeof block.data !== 'string') {
			return rawBlock;
		}
		const mediaType = typeof block.mediaType === 'string' ? block.mediaType : '';
		if (!isImageMimeType(mediaType)) {
			return rawBlock;
		}
		const image = collectImage(block.data, mediaType);
		const reference = image ? refByHash.get(image.hash) : undefined;
		const valueText = reference ? referenceValue(reference) : null;
		if (!valueText) {
			return rawBlock;
		}
		// info 登记本轮引用的原始内联内容，provider 拒绝远端引用时可精确还原
		if (image) {
			const base64 = image.bytes.toString('base64');
			registerProviderInlineReference(valueText, {
				dataUrl: `data:${image.mimeType};base64,${base64}`,
				mimeType: image.mimeType,
				base64,
			});
		}
		changed = true;
		return {
			type: 'image-url',
			url: valueText,
			...(block.providerOptions ? { providerOptions: block.providerOptions } : {}),
		};
	});
	if (!changed) {
		return null;
	}
	return { ...part, output: { ...output, value } };
}
