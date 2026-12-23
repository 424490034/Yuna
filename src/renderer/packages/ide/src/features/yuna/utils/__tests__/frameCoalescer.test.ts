// info 帧合并器契约测试：窗口内合并、到帧执行、立即执行、销毁清理

import { createFrameCoalescer } from '../../../../../../agent-chat/src/utils/frameCoalescer';

describe('createFrameCoalescer', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('合帧窗口内多次触发只执行一次', () => {
		const run = jest.fn();
		const coalescer = createFrameCoalescer({ delayMs: 500, run });

		coalescer.schedule();
		coalescer.schedule();
		coalescer.schedule();

		expect(coalescer.isPending()).toBe(true);
		expect(run).not.toHaveBeenCalled();

		jest.advanceTimersByTime(499);
		expect(run).not.toHaveBeenCalled();

		jest.advanceTimersByTime(1);
		expect(run).toHaveBeenCalledTimes(1);
		expect(coalescer.isPending()).toBe(false);
	});

	it('窗口结束后再次触发可开启新窗口', () => {
		const run = jest.fn();
		const coalescer = createFrameCoalescer({ delayMs: 200, run });

		coalescer.schedule();
		jest.advanceTimersByTime(200);
		expect(run).toHaveBeenCalledTimes(1);

		coalescer.schedule();
		jest.advanceTimersByTime(200);
		expect(run).toHaveBeenCalledTimes(2);
	});

	it('flush 立即执行挂起请求且不重复执行', () => {
		const run = jest.fn();
		const coalescer = createFrameCoalescer({ delayMs: 500, run });

		coalescer.schedule();
		coalescer.flush();
		expect(run).toHaveBeenCalledTimes(1);

		coalescer.flush();
		expect(run).toHaveBeenCalledTimes(1);

		jest.advanceTimersByTime(500);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it('dispose 清理挂起定时器，之后不再执行', () => {
		const run = jest.fn();
		const coalescer = createFrameCoalescer({ delayMs: 500, run });

		coalescer.schedule();
		coalescer.dispose();
		expect(coalescer.isPending()).toBe(false);

		jest.advanceTimersByTime(1000);
		expect(run).not.toHaveBeenCalled();
	});
});
