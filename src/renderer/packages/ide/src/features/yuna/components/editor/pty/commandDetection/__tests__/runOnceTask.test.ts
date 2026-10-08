/**
 * 单次延迟任务测试：调度、立即执行与取消语义。
 */
import { createRunOnceTask } from '../runOnceTask';

describe('createRunOnceTask', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('schedule 后到期执行一次', () => {
		const fn = jest.fn();
		const task = createRunOnceTask(fn, 20);
		task.schedule();
		expect(fn).not.toHaveBeenCalled();
		jest.advanceTimersByTime(20);
		expect(fn).toHaveBeenCalledTimes(1);
	});

	it('flush 立即同步执行且清除计时', () => {
		const fn = jest.fn();
		const task = createRunOnceTask(fn, 20);
		task.schedule();
		task.flush();
		expect(fn).toHaveBeenCalledTimes(1);
		jest.advanceTimersByTime(20);
		expect(fn).toHaveBeenCalledTimes(1);
	});

	it('cancel 阻止执行', () => {
		const fn = jest.fn();
		const task = createRunOnceTask(fn, 20);
		task.schedule();
		expect(task.isScheduled).toBe(true);
		task.cancel();
		expect(task.isScheduled).toBe(false);
		jest.advanceTimersByTime(40);
		expect(fn).not.toHaveBeenCalled();
	});
});
