import { deriveContentFromParts, type UserMessagePart } from './messageParts';
import type { IdeChatQueueItem } from '../types/queueTypes';

/** 队列条目预览：文本摘要 + 各类片段计数 */
export type QueueItemPreview = {
	/** 折叠行/行内展示的文本摘要 */
	text: string;
	/** 文件引用数量 */
	fileCount: number;
	/** 图片引用数量 */
	imageCount: number;
	/** 技能调用数量 */
	skillCount: number;
	/** 斜杠命令数量 */
	commandCount: number;
};

/** 判断未知值是否为合法用户消息片段（按 kind 白名单收窄，规避 any） */
function isUserMessagePart(value: unknown): value is UserMessagePart {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const kind = (value as { kind?: unknown }).kind;
	return (
		kind === 'text' ||
		kind === 'file_ref' ||
		kind === 'image_ref' ||
		kind === 'command' ||
		kind === 'skill_invoke'
	);
}

/** 收敛未知 parts 为消息片段数组（过滤非法项，保证后续派生安全） */
export function coerceQueueParts(parts: unknown[] | undefined): UserMessagePart[] {
	if (!Array.isArray(parts)) {
		return [];
	}
	return parts.filter(isUserMessagePart);
}

/** 折叠空白并按上限截断文本（默认 80 字，超出以省略号收尾） */
export function truncateQueueText(text: string, max = 80): string {
	const flat = text.replace(/\s+/g, ' ').trim();
	if (flat.length <= max) {
		return flat;
	}
	return `${flat.slice(0, max)}…`;
}

/** 由队列条目派生预览（文本优先取 item.text，缺失时从 parts 兜底推导） */
export function buildQueueItemPreview(item: IdeChatQueueItem): QueueItemPreview {
	const parts = coerceQueueParts(item.parts);
	const rawText =
		item.text && item.text.length > 0 ? item.text : deriveContentFromParts(parts);
	// 分类计数：图片/文件/技能/命令各记一类，文本片段不计数
	let fileCount = 0;
	let imageCount = 0;
	let skillCount = 0;
	let commandCount = 0;
	for (const part of parts) {
		if (part.kind === 'image_ref') {
			imageCount += 1;
		} else if (part.kind === 'file_ref') {
			fileCount += 1;
		} else if (part.kind === 'skill_invoke') {
			skillCount += 1;
		} else if (part.kind === 'command') {
			commandCount += 1;
		}
	}
	return { text: truncateQueueText(rawText), fileCount, imageCount, skillCount, commandCount };
}
