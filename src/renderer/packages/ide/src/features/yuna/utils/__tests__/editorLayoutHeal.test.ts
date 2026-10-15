import {
	EDITOR_LAYOUT_HEAL_DELAYS_MS,
	bindEditorLayoutHealOnVisible,
	scheduleEditorLayoutHeal,
} from '../editorLayoutHeal';

/** 编辑器布局自愈：多时点定时重排 */
describe('scheduleEditorLayoutHeal', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});
	afterEach(() => {
		jest.useRealTimers();
	});

	/** 在所有时点到期后按次触发重排 */
	it('按预置时点依次触发重排', () => {
		const heal = jest.fn();
		const timers = scheduleEditorLayoutHeal(heal);
		expect(timers).toHaveLength(EDITOR_LAYOUT_HEAL_DELAYS_MS.length);
		expect(heal).not.toHaveBeenCalled();
		const lastDelay = EDITOR_LAYOUT_HEAL_DELAYS_MS[EDITOR_LAYOUT_HEAL_DELAYS_MS.length - 1];
		jest.advanceTimersByTime(lastDelay);
		expect(heal).toHaveBeenCalledTimes(EDITOR_LAYOUT_HEAL_DELAYS_MS.length);
		for (const timer of timers) {
			window.clearTimeout(timer);
		}
	});
});

/** 窗口可见/聚焦事件绑定 */
describe('bindEditorLayoutHealOnVisible', () => {
	/** 可见态 visibilitychange 与 focus 触发，解绑后停止 */
	it('可见/聚焦时触发重排，解绑后不再触发', () => {
		const heal = jest.fn();
		const unbind = bindEditorLayoutHealOnVisible(heal);
		document.dispatchEvent(new Event('visibilitychange'));
		expect(heal).toHaveBeenCalledTimes(1);
		window.dispatchEvent(new Event('focus'));
		expect(heal).toHaveBeenCalledTimes(2);
		unbind();
		document.dispatchEvent(new Event('visibilitychange'));
		window.dispatchEvent(new Event('focus'));
		expect(heal).toHaveBeenCalledTimes(2);
	});

	/** 隐藏态不触发，恢复可见后触发 */
	it('窗口隐藏时不触发，恢复可见后触发', () => {
		const heal = jest.fn();
		const unbind = bindEditorLayoutHealOnVisible(heal);
		Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
		document.dispatchEvent(new Event('visibilitychange'));
		expect(heal).not.toHaveBeenCalled();
		Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
		document.dispatchEvent(new Event('visibilitychange'));
		expect(heal).toHaveBeenCalledTimes(1);
		unbind();
	});
});
