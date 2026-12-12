/**
 * 协作状态帧活动态：续跑快捷键、压缩中、重试中。
 * 覆盖：活动登记读写、聊天事件驱动重试态、状态帧字段下发、会话数据源读取。
 */

import {
	beginCompactionActivity,
	clearThreadActivity,
	observeChatActivity,
	onThreadActivityChange,
	readThreadActivity,
	setThreadRetrying,
} from '../../chat/threadActivityCore';
import { buildStateFrame } from '../frameBuilders';
import { createRoomRecord } from '../roomCore';
import { createIdeSessionSource } from '../sessionSource';
import { COLLAB_CONTINUE_SHORTCUTS } from '../types';

describe('线程活动态登记', () => {
	const threadId = 'thread-activity-1';

	afterEach(() => {
		clearThreadActivity(threadId);
	});

	it('压缩开始/结束成对切换压缩态', () => {
		expect(readThreadActivity(threadId)).toEqual({ isCompacting: false, isRetrying: false });
		const release = beginCompactionActivity(threadId);
		expect(readThreadActivity(threadId).isCompacting).toBe(true);
		release();
		release();
		expect(readThreadActivity(threadId).isCompacting).toBe(false);
	});

	it('auto_retry 事件驱动重试态并在结算事件后落回', () => {
		observeChatActivity({ type: 'auto_retry', threadId, status: 'retrying' });
		expect(readThreadActivity(threadId).isRetrying).toBe(true);
		observeChatActivity({ type: 'auto_retry', threadId, status: 'cleared' });
		expect(readThreadActivity(threadId).isRetrying).toBe(false);
		observeChatActivity({ type: 'auto_retry', threadId, status: 'retrying' });
		observeChatActivity({ type: 'done', threadId });
		expect(readThreadActivity(threadId).isRetrying).toBe(false);
	});

	it('活动变化通知监听器且清理后停止', () => {
		const seen: string[] = [];
		const off = onThreadActivityChange((id) => seen.push(id));
		setThreadRetrying(threadId, true);
		setThreadRetrying(threadId, true);
		setThreadRetrying(threadId, false);
		off();
		setThreadRetrying(threadId, true);
		expect(seen).toEqual([threadId, threadId]);
	});
});

describe('协作状态帧活动态', () => {
	it('房间快照携带续跑快捷键与压缩/重试态', () => {
		const room = createRoomRecord({ sessionId: 's1', roomId: 'r1', hostId: 'h1' });
		room.sessionState = {
			continueShortcuts: [...COLLAB_CONTINUE_SHORTCUTS],
			isCompacting: true,
			isRetrying: true,
		};
		const frame = buildStateFrame(room);
		expect(frame.t).toBe('state');
		if (frame.t !== 'state') {
			return;
		}
		expect(frame.continueShortcuts).toEqual(['.', 'c']);
		expect(frame.isCompacting).toBe(true);
		expect(frame.isRetrying).toBe(true);
	});

	it('会话数据源读取默认续跑快捷键与空闲活动态', () => {
		const source = createIdeSessionSource();
		const state = source.readState?.('unloaded-session');
		expect(state).toEqual({ continueShortcuts: ['.', 'c'], isCompacting: false, isRetrying: false });
	});
});
