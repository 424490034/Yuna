/**
 * 检查点状态存储：单线程单活动检查点、重复开启拒绝、清理后可重新开启。
 */

import { beginCheckpoint, clearCheckpoint, getActiveCheckpoint } from '../checkpointStateStore';

describe('checkpointStateStore', () => {
	afterEach(() => {
		clearCheckpoint('thread-a');
		clearCheckpoint('thread-b');
	});

	it('开启后可按线程读取状态', () => {
		const state = beginCheckpoint('thread-a', 'trace the failure');
		expect(state).toMatchObject({ threadId: 'thread-a', goal: 'trace the failure' });
		expect(typeof state?.startedAt).toBe('string');
		expect(getActiveCheckpoint('thread-a')).toEqual(state);
	});

	it('重复开启返回 null 且不覆盖原状态', () => {
		const first = beginCheckpoint('thread-a', 'first');
		expect(beginCheckpoint('thread-a', 'second')).toBeNull();
		expect(getActiveCheckpoint('thread-a')).toEqual(first);
	});

	it('清理后状态消失并可重新开启', () => {
		beginCheckpoint('thread-a', 'first');
		clearCheckpoint('thread-a');
		expect(getActiveCheckpoint('thread-a')).toBeNull();
		const second = beginCheckpoint('thread-a', 'second');
		expect(second?.goal).toBe('second');
	});

	it('线程之间互不影响', () => {
		beginCheckpoint('thread-a', 'a');
		expect(getActiveCheckpoint('thread-b')).toBeNull();
		beginCheckpoint('thread-b', 'b');
		clearCheckpoint('thread-a');
		expect(getActiveCheckpoint('thread-b')?.goal).toBe('b');
	});
});
