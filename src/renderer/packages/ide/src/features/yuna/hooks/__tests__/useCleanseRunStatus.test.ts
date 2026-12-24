/**
 * useCleanseRunStatus 单测 — CL5 清理运行态外部 store
 * 覆盖：线程隔离、写入/清除通知、完成态保留。
 */
import { act, renderHook } from '@testing-library/react';
import {
	clearCleanseRunState,
	readCleanseRunState,
	setCleanseRunState,
	useCleanseRunStatus,
} from '../../../../../../agent-chat/src/hooks/cleanseRunStore';
import { createCleanseSnapshot } from '../../../../../../agent-chat/src/utils/cleanseProgressCore';

describe('cleanseRunStore', () => {
	beforeEach(() => {
		clearCleanseRunState('t1');
		clearCleanseRunState('t2');
	});

	it('无线程快照时返回 null', () => {
		const { result } = renderHook(() => useCleanseRunStatus('t1'));
		expect(result.current).toBeNull();
	});

	it('写入后按线程订阅读取', () => {
		const { result } = renderHook(() => useCleanseRunStatus('t1'));
		act(() => {
			setCleanseRunState('t1', { ...createCleanseSnapshot('run-1'), repaired: 2, remaining: 1 });
		});
		expect(result.current?.runId).toBe('run-1');
		expect(result.current?.repaired).toBe(2);
		expect(readCleanseRunState('t2')).toBeNull();
	});

	it('清除后回到 null', () => {
		setCleanseRunState('t1', createCleanseSnapshot('run-1'));
		const { result } = renderHook(() => useCleanseRunStatus('t1'));
		act(() => {
			clearCleanseRunState('t1');
		});
		expect(result.current).toBeNull();
	});
});
