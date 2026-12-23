import { newSegmentId, type ComposerSegment } from './composerSegments';
import { partsToSegments, type UserMessagePart } from './messageParts';
import { coerceQueueParts } from './queuePreview';
import type { IdeChatQueueItem } from '../types/queueTypes';

/** 队列条目之间的空行分隔符（合并为单个草稿时使用） */
const QUEUE_MERGE_SEPARATOR = '\n\n';

/** 队列条目转回填片段：优先结构化 parts，缺失时回落到纯文本 */
export function queueItemToParts(item: IdeChatQueueItem): UserMessagePart[] {
	const parts = coerceQueueParts(item.parts);
	if (parts.length > 0) {
		return parts;
	}
	return item.text.length > 0 ? [{ kind: 'text', text: item.text }] : [];
}

/** 合并相邻文本片段（回填后避免多段 text 相邻导致渲染碎片；复制文本对象避免改写入参） */
function mergeAdjacentText(segments: ComposerSegment[]): ComposerSegment[] {
	const out: ComposerSegment[] = [];
	for (const segment of segments) {
		const last = out[out.length - 1];
		if (segment.kind === 'text' && last?.kind === 'text') {
			out[out.length - 1] = { ...last, text: last.text + segment.text };
			continue;
		}
		out.push(segment.kind === 'text' ? { ...segment } : segment);
	}
	return out;
}

/**
 * 将「队列条目片段（FIFO）」与「当前草稿」合并为一个可编辑草稿。
 * 顺序：队列条目在前，当前草稿追加最后；条间插入一个空行文本片段；
 * 图片/文件/技能/命令片段按原样保留（不降级为纯文本）。
 */
export function mergeQueuedPartsWithDraft(
	queuedPartsList: UserMessagePart[][],
	draftSegments: ComposerSegment[],
): ComposerSegment[] {
	const out: ComposerSegment[] = [];
	// 条间空行：仅在已有内容时插入，避免草稿开头出现空段落
	const appendSeparator = () => {
		if (out.length === 0) {
			return;
		}
		out.push({ id: newSegmentId(), kind: 'text', text: QUEUE_MERGE_SEPARATOR });
	};
	for (const parts of queuedPartsList) {
		const segments = partsToSegments(parts);
		if (segments.length === 0) {
			continue;
		}
		appendSeparator();
		out.push(...segments);
	}
	if (draftSegments.length > 0) {
		appendSeparator();
		out.push(...draftSegments);
	}
	return mergeAdjacentText(out);
}

/** 由队列条目列表派生合并草稿（flush 场景：全部待发送条目按 FIFO 合并，草稿追加最后） */
export function mergeQueueItemsWithDraft(
	items: IdeChatQueueItem[],
	draftSegments: ComposerSegment[],
): ComposerSegment[] {
	return mergeQueuedPartsWithDraft(items.map(queueItemToParts), draftSegments);
}
