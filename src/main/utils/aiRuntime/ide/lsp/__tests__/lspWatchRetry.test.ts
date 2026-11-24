/**
 * @jest-environment node
 */
import { LspWatchRetry, watchRetryDelay } from '../lspWatchRetry';

describe('watchRetryDelay', () => {
	it('按倍数指数增长并在上限处封顶', () => {
		expect(watchRetryDelay(1, 100, 10_000)).toBe(100);
		expect(watchRetryDelay(2, 100, 10_000)).toBe(200);
		expect(watchRetryDelay(3, 100, 10_000)).toBe(400);
		expect(watchRetryDelay(10, 100, 500)).toBe(500);
	});
});

describe('LspWatchRetry', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});
	afterEach(() => {
		jest.useRealTimers();
	});

	it('失败重建按 100/200/400 毫秒退避且成功重置', () => {
		const retry = jest.fn();
		const scheduler = new LspWatchRetry({ delayMs: 100, maxDelayMs: 10_000, maxRetries: 3, retry });

		scheduler.schedule('root');
		expect(scheduler.attempts('root')).toBe(1);
		jest.advanceTimersByTime(99);
		expect(retry).not.toHaveBeenCalled();
		jest.advanceTimersByTime(1);
		expect(retry).toHaveBeenCalledTimes(1);

		scheduler.schedule('root');
		jest.advanceTimersByTime(199);
		expect(retry).toHaveBeenCalledTimes(1);
		jest.advanceTimersByTime(1);
		expect(retry).toHaveBeenCalledTimes(2);

		scheduler.schedule('root');
		jest.advanceTimersByTime(399);
		expect(retry).toHaveBeenCalledTimes(2);
		jest.advanceTimersByTime(1);
		expect(retry).toHaveBeenCalledTimes(3);

		// info 监听成功后重置，下一次重建回到首次延迟
		scheduler.reset('root');
		expect(scheduler.attempts('root')).toBe(0);
		scheduler.schedule('root');
		jest.advanceTimersByTime(100);
		expect(retry).toHaveBeenCalledTimes(4);
	});

	it('达到次数上限后停止并记录日志', () => {
		const retry = jest.fn();
		const logs: string[] = [];
		const scheduler = new LspWatchRetry({
			delayMs: 50,
			maxDelayMs: 10_000,
			maxRetries: 2,
			retry,
			log: (message) => logs.push(message),
		});

		scheduler.schedule('root');
		jest.advanceTimersByTime(50);
		scheduler.schedule('root');
		jest.advanceTimersByTime(100);
		expect(retry).toHaveBeenCalledTimes(2);
		scheduler.schedule('root');
		expect(scheduler.pending('root')).toBe(false);
		expect(logs.some((message) => message.includes('耗尽'))).toBe(true);
	});

	it('同一根存在待执行重建时不重复排程', () => {
		const retry = jest.fn();
		const scheduler = new LspWatchRetry({ delayMs: 100, retry });
		scheduler.schedule('root');
		scheduler.schedule('root');
		expect(scheduler.attempts('root')).toBe(1);
		jest.advanceTimersByTime(100);
		expect(retry).toHaveBeenCalledTimes(1);
	});

	it('取消全部重建后不再触发', () => {
		const retry = jest.fn();
		const scheduler = new LspWatchRetry({ delayMs: 100, retry });
		scheduler.schedule('a');
		scheduler.schedule('b');
		scheduler.cancelAll();
		jest.advanceTimersByTime(1000);
		expect(retry).not.toHaveBeenCalled();
	});
});
