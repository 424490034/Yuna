// info useAgentSession 导航作用域单测：归一、关闭清理、线程隔离与恢复重置
import { act, renderHook } from '@testing-library/react';
import { useAgentSession } from '../../../../../../agent-chat/src/hooks/useAgentSession';
import type { AgentSessionSnapshotAgent } from '../../../../../../agent-chat/src/types/agentSessionTypes';

/** 构造最小可用子会话快照条目 */
function makeAgent(id: string): AgentSessionSnapshotAgent {
	return {
		id,
		parentAgentId: null,
		parentToolCallId: '',
		title: id,
		runProfile: 'full',
		background: false,
		status: 'completed',
		lastOutputSummary: '',
		lastInputSummary: '',
		lastResultSummary: '',
		transcriptPath: null,
		startedAt: 1,
		updatedAt: 2,
		closedAt: null,
		contextMode: 'none',
		contextTurns: null,
		childAgentIds: [],
		lastError: null,
		messages: [],
	};
}

/** 恢复线程快照（含 a/b 两个 agent） */
function restoreThread(
	restoreAgentSession: ReturnType<typeof useAgentSession>['restoreAgentSession'],
	threadId: string
): void {
	restoreAgentSession(threadId, {
		agents: { a: makeAgent('a'), b: makeAgent('b') },
		pendingUserInput: null,
	});
}

describe('useAgentSession navScopeAgentIds', () => {
	it('作用域归一：仅保留当前会话存在的 id 并去重', () => {
		const { result } = renderHook(() => useAgentSession());
		act(() => {
			restoreThread(result.current.restoreAgentSession, 't1');
		});
		act(() => {
			result.current.setSelectedAgent('t1', 'a', ['a', 'a', 'missing']);
		});
		expect(result.current.sessionsByThread.t1.navScopeAgentIds).toEqual(['a']);
	});

	it('未传或空作用域回落 null', () => {
		const { result } = renderHook(() => useAgentSession());
		act(() => {
			restoreThread(result.current.restoreAgentSession, 't1');
		});
		act(() => {
			result.current.setSelectedAgent('t1', 'a', ['a', 'b']);
		});
		expect(result.current.sessionsByThread.t1.navScopeAgentIds).toEqual(['a', 'b']);
		act(() => {
			result.current.setSelectedAgent('t1', 'a');
		});
		expect(result.current.sessionsByThread.t1.navScopeAgentIds).toBeNull();
		act(() => {
			result.current.setSelectedAgent('t1', 'a', ['a']);
		});
		act(() => {
			result.current.setSelectedAgent('t1', 'a', []);
		});
		expect(result.current.sessionsByThread.t1.navScopeAgentIds).toBeNull();
	});

	it('关闭详情时清理作用域', () => {
		const { result } = renderHook(() => useAgentSession());
		act(() => {
			restoreThread(result.current.restoreAgentSession, 't1');
		});
		act(() => {
			result.current.setSelectedAgent('t1', 'a', ['a', 'b']);
		});
		act(() => {
			result.current.setSelectedAgent('t1', null);
		});
		expect(result.current.sessionsByThread.t1.selectedAgentId).toBeNull();
		expect(result.current.sessionsByThread.t1.navScopeAgentIds).toBeNull();
	});

	it('不同线程作用域互相隔离', () => {
		const { result } = renderHook(() => useAgentSession());
		act(() => {
			restoreThread(result.current.restoreAgentSession, 't1');
			restoreThread(result.current.restoreAgentSession, 't2');
		});
		act(() => {
			result.current.setSelectedAgent('t1', 'a', ['a', 'b']);
		});
		expect(result.current.sessionsByThread.t1.navScopeAgentIds).toEqual(['a', 'b']);
		expect(result.current.sessionsByThread.t2.navScopeAgentIds).toBeNull();
	});

	it('恢复快照时保留仍存在的导航作用域', () => {
		const { result } = renderHook(() => useAgentSession());
		act(() => {
			restoreThread(result.current.restoreAgentSession, 't1');
		});
		act(() => {
			result.current.setSelectedAgent('t1', 'a', ['a']);
		});
		act(() => {
			restoreThread(result.current.restoreAgentSession, 't1');
		});
		expect(result.current.sessionsByThread.t1.navScopeAgentIds).toEqual(['a']);
	});

	it('恢复快照时剔除已不存在的导航 id', () => {
		const { result } = renderHook(() => useAgentSession());
		act(() => {
			restoreThread(result.current.restoreAgentSession, 't1');
		});
		act(() => {
			result.current.setSelectedAgent('t1', 'a', ['a', 'gone']);
		});
		act(() => {
			result.current.restoreAgentSession('t1', {
				agents: { a: makeAgent('a') },
				pendingUserInput: null,
			});
		});
		expect(result.current.sessionsByThread.t1.navScopeAgentIds).toEqual(['a']);
	});

	it('快照刷新保留用户固定的已完成选中项', () => {
		const { result } = renderHook(() => useAgentSession());
		act(() => {
			restoreThread(result.current.restoreAgentSession, 't1');
		});
		act(() => {
			result.current.setSelectedAgent('t1', 'a', ['a']);
		});
		act(() => {
			result.current.restoreAgentSession('t1', {
				agents: {
					a: makeAgent('a'),
					b: { ...makeAgent('b'), status: 'running', updatedAt: 10 },
				},
				pendingUserInput: null,
			});
		});
		expect(result.current.sessionsByThread.t1.selectedAgentId).toBe('a');
	});

	it('未固定选中时快照刷新仍自动跟随最新活跃项', () => {
		const { result } = renderHook(() => useAgentSession());
		act(() => {
			restoreThread(result.current.restoreAgentSession, 't1');
		});
		act(() => {
			result.current.restoreAgentSession('t1', {
				agents: {
					a: makeAgent('a'),
					c: { ...makeAgent('c'), status: 'running', updatedAt: 10 },
				},
				pendingUserInput: null,
			});
		});
		expect(result.current.sessionsByThread.t1.selectedAgentId).toBe('c');
	});
});
