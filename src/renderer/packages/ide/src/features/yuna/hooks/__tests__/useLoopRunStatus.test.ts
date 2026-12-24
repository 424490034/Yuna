/**
 * 循环运行状态订阅 hook 测试（AK5 数据源）：
 * loop_state 推送事件驱动状态出现/更新/消失；线程切换不串扰。
 */
import { renderHook, act } from '@testing-library/react';
import { setLoopRunState, clearLoopRunState, useLoopRunStatus } from '../../../../../../agent-chat/src/hooks/loopRunStore';

/** 每用例前清空 store（模块级单例） */
beforeEach(() => {
	clearLoopRunState('t1');
	clearLoopRunState('t2');
});

/** 无状态返回 null（零痕迹） */
it('无循环状态返回 null', () => {
	const { result } = renderHook(() => useLoopRunStatus('t1'));
	expect(result.current).toBeNull();
});

/** 写入运行态后 hook 返回快照 */
it('写入运行态后返回快照', () => {
	const { result } = renderHook(() => useLoopRunStatus('t1'));
	act(() => {
		setLoopRunState('t1', { status: 'running', round: 2, maxRounds: 10 });
	});
	expect(result.current).toEqual({ status: 'running', round: 2, maxRounds: 10 });
});

/** 状态消失（清除）后回 null */
it('清除后返回 null', () => {
	const { result } = renderHook(() => useLoopRunStatus('t1'));
	act(() => {
		setLoopRunState('t1', { status: 'running', round: 1, maxRounds: 5 });
	});
	act(() => {
		clearLoopRunState('t1');
	});
	expect(result.current).toBeNull();
});

/** 线程隔离：切换线程读取各自状态 */
it('线程状态互相隔离', () => {
	const { result, rerender } = renderHook(({ threadId }) => useLoopRunStatus(threadId), {
		initialProps: { threadId: 't1' },
	});
	act(() => {
		setLoopRunState('t2', { status: 'armed', round: 0, maxRounds: 3 });
	});
	rerender({ threadId: 't2' });
	expect(result.current).toEqual({ status: 'armed', round: 0, maxRounds: 3 });
	rerender({ threadId: 't1' });
	expect(result.current).toBeNull();
});
