/**
 * blobBroker/media — 图片载荷解析与内容寻址哈希（纯函数）。
 *
 * 职责：把消息里的 data URL / 裸 base64 / 已外链地址统一解析为
 * 「原始字节 + MIME + 原始文本字节数」，内容哈希沿用 sha256 口径，
 * 与本地 blob 注册表的内容寻址语义一致。
 */

import { createHash } from 'node:crypto';

/** 单条图片载荷解析结果 */
export interface ParsedImagePayload {
	/** 原始字节 */
	bytes: Buffer;
	/** MIME 类型 */
	mimeType: string;
	/** 原始文本字节数（用于节省统计） */
	inlineBytes: number;
}

/** data URL 解析结果 */
interface ParsedDataUrl {
	/** MIME 类型 */
	mimeType: string;
	/** base64 正文 */
	base64: string;
}

/** 判断 MIME 是否为图片 */
export function isImageMimeType(mimeType: string): boolean {
	return /^image\/[a-z0-9.+-]+$/i.test(mimeType);
}

/** 解析 data URL（仅接受图片类型） */
function parseDataUrl(raw: string): ParsedDataUrl | null {
	const match = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]*)$/i.exec(raw);
	if (!match) {
		return null;
	}
	return { mimeType: match[1], base64: match[2] };
}

/**
 * 判断字符串是否为裸 base64。
 * 已声明图片 MIME 时接受较短的内容（工具结果媒体块通常是裸 base64）；
 * 未声明 MIME 时要求足够长度，避免把普通文本误判为图片。
 */
function looksLikeBase64(raw: string, declaredImage: boolean): boolean {
	if (!/^[A-Za-z0-9+/=\s]+$/.test(raw)) {
		return false;
	}
	if (raw.length > 64) {
		return true;
	}
	return declaredImage && raw.length >= 8 && raw.length % 4 === 0;
}

/**
 * 解析图片载荷：data URL / 裸 base64 解析为字节；已外链地址返回 null。
 * @param raw 消息中的图片字段原文
 * @param declaredMime 声明 MIME（裸 base64 时使用）
 * @returns 解析结果；非图片/已外链/非法内容返回 null
 */
export function parseImagePayload(
	raw: string,
	declaredMime?: string,
): ParsedImagePayload | null {
	if (!raw) {
		return null;
	}
	if (/^(https?:|blob:)/i.test(raw)) {
		return null;
	}
	const dataUrl = parseDataUrl(raw);
	if (dataUrl) {
		if (!isImageMimeType(dataUrl.mimeType)) {
			return null;
		}
		const bytes = Buffer.from(dataUrl.base64, 'base64');
		if (bytes.length === 0) {
			return null;
		}
		return {
			bytes,
			mimeType: dataUrl.mimeType,
			inlineBytes: Buffer.byteLength(raw, 'utf8'),
		};
	}
	if (looksLikeBase64(raw, Boolean(declaredMime && isImageMimeType(declaredMime)))) {
		const mimeType =
			declaredMime && isImageMimeType(declaredMime) ? declaredMime : 'image/png';
		const bytes = Buffer.from(raw, 'base64');
		if (bytes.length === 0) {
			return null;
		}
		return {
			bytes,
			mimeType,
			inlineBytes: Buffer.byteLength(raw, 'utf8'),
		};
	}
	return null;
}

/** 计算内容 sha256（小写十六进制） */
export function hashImageBytes(bytes: Buffer): string {
	return createHash('sha256').update(bytes).digest('hex');
}

/** 图片 MIME 到扩展名（未知回落 bin） */
export function extensionForMime(mimeType: string): string {
	const normalized = mimeType.toLowerCase();
	if (normalized.includes('png')) return 'png';
	if (normalized.includes('jpeg') || normalized.includes('jpg')) return 'jpg';
	if (normalized.includes('webp')) return 'webp';
	if (normalized.includes('gif')) return 'gif';
	if (normalized.includes('bmp')) return 'bmp';
	if (normalized.includes('svg')) return 'svg';
	return 'bin';
}

/** 由内容哈希与扩展名生成上传文件名 */
export function filenameForHash(hash: string, mimeType: string): string {
	return `${hash.slice(0, 16)}.${extensionForMime(mimeType)}`;
}

/** 统计用引用文本（URL 优先，其次占位 URL，最后文件 id） */
export function referenceTextForStats(reference: {
	url?: string;
	markerUrl?: string;
	fileId?: string;
}): string {
	return reference.url ?? reference.markerUrl ?? reference.fileId ?? '';
}
