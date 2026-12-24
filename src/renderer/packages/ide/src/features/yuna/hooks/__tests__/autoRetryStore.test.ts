/**
 * 自动重试进行态 store 测试：
 * 同一线程多次写入只保留最新一条；终态清除后读取为 null。
 */
import {
	clearAutoRetryStatus,
	readAutoRetryStatus,
	setAutoRetryStatus,
} from '../../../../../../agent-chat/src/hooks/autoRetryStore';

describe('autoRetryStore', () => {
	it('同一线程多次重试只保留最新一条', () => {
		setAutoRetryStatus('t1', { attempt: 1, maxAttempts: 3, reason: 'network' });
		setAutoRetryStatus('t1', { attempt: 2, maxAttempts: 3, reason: 'server' });
		const snapshot = readAutoRetryStatus('t1');
		expect(snapshot?.attempt).toBe(2);
		expect(snapshot?.reason).toBe('server');
	});

	it('终态清除后读取为 null', () => {
		setAutoRetryStatus('t2', { attempt: 1, maxAttempts: 3, reason: 'timeout' });
		clearAutoRetryStatus('t2');
		expect(readAutoRetryStatus('t2')).toBeNull();
	});

	it('不同线程互不串扰', () => {
		setAutoRetryStatus('a', { attempt: 1, maxAttempts: 3, reason: 'network' });
		setAutoRetryStatus('b', { attempt: 1, maxAttempts: 3, reason: 'rate-limit' });
		clearAutoRetryStatus('a');
		expect(readAutoRetryStatus('a')).toBeNull();
		expect(readAutoRetryStatus('b')?.reason).toBe('rate-limit');
		clearAutoRetryStatus('b');
	});
});
