// info debugStateStore 单测：事件入 store / 活跃会话登记 / 终态清理

import {
	applyDapBreakpoints,
	applyDebugResultEvent,
	applyIdeDapStateEvent,
	normalizeDapFilePath,
	readActiveDebugSession,
	readDapBreakpointsForFile,
	readDapBreakpointsForThread,
	readDebugSelectedSessionId,
	readDebugSessions,
	readDebugSessionsForThread,
	readLastDapEvent,
	readLastDebugResult,
	selectDebugSession,
	subscribeDebugState,
	type IdeDapStateEvent,
} from '../../../../../../agent-chat/src/utils/debugStateStore';
import type { IdeDapSessionSnapshot } from '../../../../../../agent-chat/src/types/ipcTypes';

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

	it('记录最近一次 ide_dap_state 事件', () => {
		const event = buildEvent({ kind: 'breakpointsChanged' });
		applyIdeDapStateEvent(event);
		expect(readLastDapEvent()).toBe(event);
		expect(readLastDapEvent()?.kind).toBe('breakpointsChanged');
	});

	it('按线程过滤会话快照', () => {
		applyIdeDapStateEvent(
			buildEvent({
				sessions: [buildSession('sess-1', { threadId: 't1' }), buildSession('sess-2', { threadId: 't2' })],
			}),
		);
		expect(readDebugSessionsForThread('t1').map((session) => session.id)).toEqual(['sess-1']);
		expect(readDebugSessionsForThread('t2').map((session) => session.id)).toEqual(['sess-2']);
		expect(readDebugSessionsForThread('t3')).toHaveLength(0);
	});

	it('选中会话写入，会话移除后兜底清除', () => {
		applyIdeDapStateEvent(buildEvent());
		selectDebugSession('sess-1');
		expect(readDebugSelectedSessionId()).toBe('sess-1');
		applyIdeDapStateEvent(buildEvent({ kind: 'terminated', sessions: [] }));
		expect(readDebugSelectedSessionId()).toBeNull();
	});
});

describe('debugStateStore 调试结果与断点', () => {
	beforeEach(() => {
		applyIdeDapStateEvent(buildEvent({ kind: 'sessionListChanged', sessions: [] }));
		selectDebugSession(null);
		applyDapBreakpoints('thread-reset', []);
	});

	it('applyDebugResultEvent 收敛最近一次结果并通知', () => {
		const listener = jest.fn();
		const unsubscribe = subscribeDebugState(listener);
		const view = { group: 'inspect', action: 'threads', ok: true, payload: null, fallbackText: 'ok' };
		applyDebugResultEvent({ type: 'ide_debug_result', threadId: 't1', action: 'threads', view });
		const record = readLastDebugResult();
		expect(record?.threadId).toBe('t1');
		expect(record?.action).toBe('threads');
		expect(record?.view).toBe(view);
		expect(listener).toHaveBeenCalled();
		unsubscribe();
	});

	it('applyDapBreakpoints 按线程整体替换快照', () => {
		applyDapBreakpoints('t1', [{ file: '/w/main.py', line: 3, verified: true }]);
		expect(readDapBreakpointsForThread('t1')).toHaveLength(1);
		applyDapBreakpoints('t1', [{ file: '/w/main.py', line: 7 }]);
		expect(readDapBreakpointsForThread('t1')).toEqual([{ file: '/w/main.py', line: 7 }]);
		expect(readDapBreakpointsForThread('t2')).toHaveLength(0);
	});

	it('按文件过滤断点且 Windows 路径不区分大小写', () => {
		applyDapBreakpoints('t1', [{ file: 'C:\\Work\\Main.py', line: 3 }]);
		expect(readDapBreakpointsForFile('c:/work/main.py')).toEqual([{ file: 'C:\\Work\\Main.py', line: 3 }]);
		expect(readDapBreakpointsForFile('D:/other.py')).toHaveLength(0);
	});

	it('normalizeDapFilePath 统一分隔符并仅对盘符路径忽略大小写', () => {
		expect(normalizeDapFilePath('C:\\Work\\\\Main.py')).toBe('c:/work/main.py');
		expect(normalizeDapFilePath('/Work/Main.py')).toBe('/Work/Main.py');
	});
});
