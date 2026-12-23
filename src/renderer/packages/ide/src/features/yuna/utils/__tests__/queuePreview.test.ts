/**
 * 队列条目预览派生测试：按片段类型计数 + 文本摘要截断。
 */
import { buildQueueItemPreview, coerceQueueParts, truncateQueueText } from '../../../../../../agent-chat/src/utils/queuePreview';
import type { IdeChatQueueItem } from '../../../../../../agent-chat/src/types/queueTypes';

describe('buildQueueItemPreview', () => {
	it('按片段类型计数并派生文本摘要', () => {
		const item: IdeChatQueueItem = {
			id: 'q1',
			createdAt: 0,
			status: 'queued',
			text: '请优化这段代码',
			parts: [
				{ kind: 'text', text: '请优化这段代码' },
				{
					kind: 'image_ref',
					relPath: 'a.png',
					mimeType: 'image/png',
					sizeBytes: 0,
					width: 0,
					height: 0,
					sha256: '',
				},
				{ kind: 'file_ref', relPath: 'a.ts' },
				{ kind: 'skill_invoke', slug: 'review', name: 'review' },
				{ kind: 'command', command: 'compact' },
			],
		};

		const preview = buildQueueItemPreview(item);

		expect(preview).toEqual({
			text: '请优化这段代码',
			imageCount: 1,
			fileCount: 1,
			skillCount: 1,
			commandCount: 1,
		});
	});

	it('parts 缺失时回落到 item.text', () => {
		const item: IdeChatQueueItem = { id: 'q2', createdAt: 0, status: 'queued', text: '仅文本' };
		expect(buildQueueItemPreview(item).text).toBe('仅文本');
	});

	it('非法片段被 coerceQueueParts 过滤，计数不受影响', () => {
		const parts = coerceQueueParts([{ kind: 'text', text: 'ok' }, null, { foo: 1 }, 42]);
		expect(parts).toHaveLength(1);
		expect(buildQueueItemPreview({ id: 'q3', createdAt: 0, status: 'queued', text: '', parts }).fileCount).toBe(0);
	});
});

describe('truncateQueueText', () => {
	it('折叠空白并去除首尾空格', () => {
		expect(truncateQueueText('a   b\nc')).toBe('a b c');
	});

	it('超过上限时截断并追加省略号', () => {
		expect(truncateQueueText('x'.repeat(100), 10)).toBe('xxxxxxxxxx…');
	});
});
