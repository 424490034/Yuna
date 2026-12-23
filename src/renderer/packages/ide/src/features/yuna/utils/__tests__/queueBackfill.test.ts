/**
 * 队列回填/合并工具测试：验证「队列在前、草稿最后、条间空行」规则与片段保真。
 */
import {
	mergeQueueItemsWithDraft,
	mergeQueuedPartsWithDraft,
	queueItemToParts,
} from '../../../../../../agent-chat/src/utils/queueBackfill';
import type { ComposerSegment } from '../../../../../../agent-chat/src/utils/composerSegments';
import type { UserMessagePart } from '../../../../../../agent-chat/src/utils/messageParts';
import type { IdeChatQueueItem } from '../../../../../../agent-chat/src/types/queueTypes';

/** 构造纯文本片段 */
function textPart(text: string): UserMessagePart {
	return { kind: 'text', text };
}

describe('queueItemToParts', () => {
	it('优先使用结构化 parts', () => {
		const item: IdeChatQueueItem = {
			id: 'q1',
			createdAt: 0,
			status: 'queued',
			text: '缓存文本',
			parts: [{ kind: 'text', text: '结构化文本' }],
		};
		expect(queueItemToParts(item)).toEqual([{ kind: 'text', text: '结构化文本' }]);
	});

	it('parts 缺失时回落到纯文本', () => {
		const item: IdeChatQueueItem = { id: 'q2', createdAt: 0, status: 'queued', text: '仅文本' };
		expect(queueItemToParts(item)).toEqual([{ kind: 'text', text: '仅文本' }]);
	});

	it('parts 与文本皆空时返回空数组', () => {
		const item: IdeChatQueueItem = { id: 'q3', createdAt: 0, status: 'queued', text: '', parts: [] };
		expect(queueItemToParts(item)).toEqual([]);
	});
});

describe('mergeQueuedPartsWithDraft', () => {
	it('队列条目在前、草稿最后，条间以空行合并为单个文本段', () => {
		const draft: ComposerSegment[] = [{ id: 'd1', kind: 'text', text: '草稿' }];
		const merged = mergeQueuedPartsWithDraft(
			[[textPart('第一条')], [textPart('第二条')]],
			draft,
		);
		expect(merged).toHaveLength(1);
		expect(merged[0]).toMatchObject({ kind: 'text', text: '第一条\n\n第二条\n\n草稿' });
	});

	it('空草稿时仅合并队列条目', () => {
		const merged = mergeQueuedPartsWithDraft([[textPart('A')], [textPart('B')]], []);
		expect(merged).toEqual([expect.objectContaining({ kind: 'text', text: 'A\n\nB' })]);
	});

	it('空 parts 的条目被跳过且不产生多余空行', () => {
		const merged = mergeQueuedPartsWithDraft([[], [textPart('A')]], []);
		expect(merged).toEqual([expect.objectContaining({ kind: 'text', text: 'A' })]);
	});

	it('图片/文件片段原样保留，不降级为纯文本', () => {
		const first: UserMessagePart[] = [
			textPart('看图'),
			{
				kind: 'image_ref',
				relPath: 'a.png',
				mimeType: 'image/png',
				sizeBytes: 0,
				width: 0,
				height: 0,
				sha256: '',
			},
		];
		const draft: ComposerSegment[] = [{ id: 'd1', kind: 'text', text: '草稿' }];
		const merged = mergeQueuedPartsWithDraft([first], draft);
		const kinds = merged.map((segment) => segment.kind);
		expect(kinds).toEqual(['text', 'file', 'text']);
		expect(merged[1]).toMatchObject({ kind: 'file', path: 'a.png' });
		expect(merged[2]).toMatchObject({ kind: 'text', text: '\n\n草稿' });
	});

	it('技能片段保留为 skill 段', () => {
		const parts: UserMessagePart[] = [{ kind: 'skill_invoke', slug: 'review', name: 'review' }];
		const merged = mergeQueuedPartsWithDraft([parts], []);
		expect(merged).toEqual([expect.objectContaining({ kind: 'skill', slug: 'review', name: 'review' })]);
	});

	it('不改写入参草稿片段（文本合成为新对象）', () => {
		const draftText: ComposerSegment = { id: 'd1', kind: 'text', text: '草稿' };
		const merged = mergeQueuedPartsWithDraft([[textPart('A')]], [draftText]);
		expect(draftText.text).toBe('草稿');
		expect(merged[merged.length - 1]).not.toBe(draftText);
	});
});

describe('mergeQueueItemsWithDraft', () => {
	it('按 FIFO 顺序合并条目并追加草稿', () => {
		const items: IdeChatQueueItem[] = [
			{ id: 'q1', createdAt: 0, status: 'queued', text: '一' },
			{ id: 'q2', createdAt: 1, status: 'queued', text: '二' },
		];
		const draft: ComposerSegment[] = [{ id: 'd1', kind: 'text', text: '草稿' }];
		const merged = mergeQueueItemsWithDraft(items, draft);
		expect(merged).toEqual([expect.objectContaining({ kind: 'text', text: '一\n\n二\n\n草稿' })]);
	});
});
