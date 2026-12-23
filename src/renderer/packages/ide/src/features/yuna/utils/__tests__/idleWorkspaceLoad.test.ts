/**
 * idleWorkspaceLoad.test — 空闲期工作区加载调度测试
 */
import { scheduleIdleWorkspaceLoad } from '../idleWorkspaceLoad';

describe('scheduleIdleWorkspaceLoad', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		Object.defineProperty(window, 'requestIdleCallback', { value: undefined, configurable: true });
	});
	afterEach(() => {
		jest.useRealTimers();
	});

	it('无 requestIdleCallback 时经延时回调执行', () => {
		const fn = jest.fn();
		const cancel = scheduleIdleWorkspaceLoad(fn);
		expect(fn).not.toHaveBeenCalled();
		jest.advanceTimersByTime(120);
		expect(fn).toHaveBeenCalledTimes(1);
		cancel();
	});

	it('取消后不再执行回调', () => {
		const fn = jest.fn();
		const cancel = scheduleIdleWorkspaceLoad(fn);
		cancel();
		jest.advanceTimersByTime(200);
		expect(fn).not.toHaveBeenCalled();
	});
});
