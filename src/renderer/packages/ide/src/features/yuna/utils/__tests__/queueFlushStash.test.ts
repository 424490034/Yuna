// info 离屏会话待回填条目暂存表单测：暂存/取出清空/按会话隔离/空值防御
import type { IdeChatQueueItem } from '../../../../../../agent-chat/src/types/queueTypes';
import { stashFlushedQueueItems, takeFlushedQueueItems } from '../../../../../../agent-chat/src/utils/queueFlushStash';

/** 构造队列条目 */
function item(id: string): IdeChatQueueItem {
	return { id, createdAt: 0, status: 'queued', text: id };
}

describe('queueFlushStash', () => {
	it('未暂存时取出返回 null', () => {
		expect(takeFlushedQueueItems('thread-none')).toBeNull();
	});

	it('暂存后可取出且取出即清空', () => {
		stashFlushedQueueItems('t1', [item('a'), item('b')]);
		expect(takeFlushedQueueItems('t1')?.map((entry) => entry.id)).toEqual(['a', 'b']);
		expect(takeFlushedQueueItems('t1')).toBeNull();
	});

	it('同一会话多次暂存按序累加（FIFO 保序）', () => {
		stashFlushedQueueItems('t2', [item('a')]);
		stashFlushedQueueItems('t2', [item('b')]);
		expect(takeFlushedQueueItems('t2')?.map((entry) => entry.id)).toEqual(['a', 'b']);
	});

	it('按会话隔离，互不串扰', () => {
		stashFlushedQueueItems('t3', [item('a')]);
		expect(takeFlushedQueueItems('t4')).toBeNull();
		expect(takeFlushedQueueItems('t3')?.map((entry) => entry.id)).toEqual(['a']);
	});

	it('空 threadId 或空条目不写入', () => {
		stashFlushedQueueItems('', [item('a')]);
		stashFlushedQueueItems('t5', []);
		expect(takeFlushedQueueItems('')).toBeNull();
		expect(takeFlushedQueueItems('t5')).toBeNull();
	});
});
