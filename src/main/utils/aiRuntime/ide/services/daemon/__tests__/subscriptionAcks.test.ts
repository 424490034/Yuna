/**
 * subscriptionAcks 单测 — 回执合并、重复标识幂等与失败恢复。
 */

import { CompletionAckQueue } from '../unified/subscriptionAcks';

describe('CompletionAckQueue', () => {
	it('按归属者合并回执并对重复标识去重', () => {
		const queue = new CompletionAckQueue();
		queue.add('owner-a', 'cmp-1');
		queue.add('owner-a', 'cmp-2');
		queue.add('owner-a', 'cmp-1');
		queue.add('owner-b', 'cmp-3');
		expect(queue.size).toBe(3);

		const groups = queue.drain();
		expect(groups).toEqual([
			{ owner: 'owner-a', completionIds: ['cmp-1', 'cmp-2'] },
			{ owner: 'owner-b', completionIds: ['cmp-3'] },
		]);
		expect(queue.size).toBe(0);
		expect(queue.drain()).toBeUndefined();
	});

	it('提交失败恢复后再次合并仍保持幂等', () => {
		const queue = new CompletionAckQueue();
		queue.add('owner-a', 'cmp-1');
		const groups = queue.drain();
		if (!groups) throw new Error('expected pending acks');
		queue.restore(groups);
		queue.add('owner-a', 'cmp-1');
		queue.add('owner-a', 'cmp-2');

		expect(queue.drain()).toEqual([{ owner: 'owner-a', completionIds: ['cmp-1', 'cmp-2'] }]);
	});

	it('关闭时清空全部待回执项', () => {
		const queue = new CompletionAckQueue();
		queue.add('owner-a', 'cmp-1');
		queue.clear();
		expect(queue.size).toBe(0);
		expect(queue.drain()).toBeUndefined();
	});
});
