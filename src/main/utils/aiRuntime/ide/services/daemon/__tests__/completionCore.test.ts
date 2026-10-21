/**
 * completionCore 单测 — 完成通知去重与投递判定。
 *
 * 覆盖：去重键形态；已投递判定与标记；待重放项筛选（去重）；
 * 来源线程已删除时丢弃、存在时投递。
 */

import {
	completionKeyOf,
	completionKeyText,
	isCompletionSeen,
	markCompletionSeen,
	selectPendingCompletions,
	shouldDeliverCompletion,
} from '../completionCore';
import type { DaemonCompletionNotification } from '../protocolTypes';

/** 构造完成事件 */
function notification(
	name: string,
	id: string,
	startedAt: number,
): DaemonCompletionNotification {
	return {
		event: 'daemon-completed',
		completionId: `${name}-${id}`,
		owner: 'thread-1',
		daemon: {
			name,
			id,
			state: 'exited',
			createdAt: 1,
			startedAt,
			restartCount: 0,
			outputBytes: 0,
			persist: false,
			detached: false,
		},
	};
}

describe('completionKeyOf', () => {
	it('取服务名、实例标识与启动时间', () => {
		const key = completionKeyOf(notification('svc', 'inst-1', 123));
		expect(key.name).toBe('svc');
		expect(key.id).toBe('inst-1');
		expect(key.startedAt).toBe(123);
	});

	it('不同实例产生不同去重键', () => {
		expect(completionKeyText(completionKeyOf(notification('svc', 'a', 1)))).not.toBe(
			completionKeyText(completionKeyOf(notification('svc', 'b', 1))),
		);
	});
});

describe('isCompletionSeen / markCompletionSeen', () => {
	it('标记后可判定为已投递', () => {
		const seen = new Set<string>();
		const event = notification('svc', 'inst-1', 1);
		expect(isCompletionSeen(seen, event)).toBe(false);
		markCompletionSeen(seen, event);
		expect(isCompletionSeen(seen, event)).toBe(true);
	});
});

describe('selectPendingCompletions', () => {
	it('筛出未回执项并按去重键去重', () => {
		const seen = new Set<string>();
		const first = notification('svc', 'inst-1', 1);
		markCompletionSeen(seen, first);
		const second = notification('svc', 'inst-2', 2);
		const pending = [first, second, second];
		const selected = selectPendingCompletions(pending, seen);
		expect(selected).toHaveLength(1);
		expect(selected[0].daemon.id).toBe('inst-2');
	});
});

describe('shouldDeliverCompletion', () => {
	it('来源线程已删除时丢弃', () => {
		expect(shouldDeliverCompletion(false)).toBe(false);
	});

	it('来源线程存在时投递（对话重写不影响）', () => {
		expect(shouldDeliverCompletion(true)).toBe(true);
	});
});
