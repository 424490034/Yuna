// info debugStateStore 单测：事件入 store / 活跃会话登记 / 终态清理

import {
	applyIdeDapStateEvent,
	readActiveDebugSession,
	readDebugSessions,
	subscribeDebugState,
	type IdeDapStateEvent,
} from '../debugStateStore';
import type { IdeDapSessionSnapshot } from '../../types/ipcTypes';

/** 构造会话快照 */
function buildSession(id: string, overrides: Partial<IdeDapSessionSnapshot> = {}): IdeDapSessionSnapshot {
	return {
		id,
		threadId: `thread-${id}`,
		adapter: 'debugpy',
		program: '/w/main.py',
		state: 'stopped',
		status: 'stopped',
		cwd: '/w',
		launchedAt: '2026-01-01T00:00:00.000Z',
		lastUsedAt: '2026-01-01T00:00:00.000Z',
		capabilities: {},
		breakpointFiles: 0,
		breakpointCount: 0,
		functionBreakpointCount: 0,
		outputBytes: 0,
		outputTruncated: false,
		exitCode: null,
		needsConfigurationDone: false,
		...overrides,
	};
}

/** 构造状态事件 */
function buildEvent(overrides: Partial<IdeDapStateEvent> = {}): IdeDapStateEvent {
	return {
		threadId: 'thread-sess-1',
		sessionId: 'sess-1',
		kind: 'stopped',
		sessions: [buildSession('sess-1')],
		...overrides,
	};
}

describe('debugStateStore', () => {
	beforeEach(() => {
		// info 以空列表事件复位 store
		applyIdeDapStateEvent(buildEvent({ kind: 'sessionListChanged', sessions: [] }));
	});

	it('stopped 事件写入会话并登记活跃会话', () => {
		applyIdeDapStateEvent(buildEvent());
		expect(readDebugSessions()).toHaveLength(1);
		expect(readActiveDebugSession()?.id).toBe('sess-1');
	});

	it('continued 事件更新快照但保持活跃会话', () => {
		applyIdeDapStateEvent(buildEvent());
		applyIdeDapStateEvent(
			buildEvent({
				kind: 'continued',
				sessions: [buildSession('sess-1', { state: 'running', status: 'running' })],
			}),
		);
		expect(readActiveDebugSession()?.state).toBe('running');
	});

	it('terminated 事件：终态会话从列表清除且活跃会话复位', () => {
		applyIdeDapStateEvent(buildEvent());
		applyIdeDapStateEvent(
			buildEvent({
				kind: 'terminated',
				sessions: [],
			}),
		);
		expect(readDebugSessions()).toHaveLength(0);
		expect(readActiveDebugSession()).toBeNull();
	});

	it('exited 事件：列表收敛后活跃会话兜底清除', () => {
		applyIdeDapStateEvent(buildEvent());
		applyIdeDapStateEvent(
			buildEvent({
				kind: 'exited',
				sessions: [buildSession('sess-2')],
			}),
		);
		expect(readActiveDebugSession()).toBeNull();
		expect(readDebugSessions()).toHaveLength(1);
	});

	it('写入时通知订阅者', () => {
		const listener = jest.fn();
		const unsubscribe = subscribeDebugState(listener);
		applyIdeDapStateEvent(buildEvent());
		expect(listener).toHaveBeenCalled();
		unsubscribe();
	});
});
