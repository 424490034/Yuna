/**
 * settingsDomainPersist.test — 设置域延迟落盘合并、立即 flush 与卸载兜底。
 */
import { createSettingsDomainPersistScheduler } from '../../../../../../agent-chat/src/utils/settingsDomainPersist';

describe('settingsDomainPersist 调度器', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('同域高频变更只写最后一份（合并窗口内不请求）', () => {
		const write = jest.fn();
		const scheduler = createSettingsDomainPersistScheduler({ write });

		scheduler.schedule('editor', { editor: { v: 1 } });
		scheduler.schedule('editor', { editor: { v: 2 } });
		expect(write).not.toHaveBeenCalled();

		jest.advanceTimersByTime(500);
		expect(write).toHaveBeenCalledTimes(1);
		expect(write).toHaveBeenCalledWith({ editor: { v: 2 } });
	});

	it('同域不同子键的连续补丁深度合并，后一个补丁不吞掉前一个', () => {
		const write = jest.fn();
		const scheduler = createSettingsDomainPersistScheduler({ write });

		scheduler.schedule('preferences', { preferences: { startupWindow: 'agent' } });
		scheduler.schedule('preferences', { preferences: { chatAutoScroll: false } });
		jest.advanceTimersByTime(500);

		expect(write).toHaveBeenCalledTimes(1);
		expect(write).toHaveBeenCalledWith({
			preferences: { startupWindow: 'agent', chatAutoScroll: false },
		});
	});

	it('不同设置域各自独立落盘', () => {
		const write = jest.fn();
		const scheduler = createSettingsDomainPersistScheduler({ write });

		scheduler.schedule('editor', { editor: { v: 1 } });
		scheduler.schedule('team', { team: { v: 2 } });

		jest.advanceTimersByTime(500);
		expect(write).toHaveBeenCalledTimes(2);
	});

	it('flush 立即写出待落盘域且不会二次写出', () => {
		const write = jest.fn();
		const scheduler = createSettingsDomainPersistScheduler({ write });

		scheduler.schedule('preferences', { preferences: { startupWindow: 'editor' } });
		scheduler.flush();

		expect(write).toHaveBeenCalledTimes(1);
		expect(write).toHaveBeenCalledWith({ preferences: { startupWindow: 'editor' } });

		jest.advanceTimersByTime(1000);
		expect(write).toHaveBeenCalledTimes(1);
	});

	it('dispose 清理计时器并补写剩余内容', () => {
		const write = jest.fn();
		const scheduler = createSettingsDomainPersistScheduler({ write });

		scheduler.schedule('models:entries', { models: { entries: [] } });
		scheduler.dispose();

		expect(write).toHaveBeenCalledTimes(1);
		jest.advanceTimersByTime(1000);
		expect(write).toHaveBeenCalledTimes(1);
	});

	it('flush 指定域只写该域', () => {
		const write = jest.fn();
		const scheduler = createSettingsDomainPersistScheduler({ write });

		scheduler.schedule('editor', { editor: { v: 1 } });
		scheduler.schedule('team', { team: { v: 2 } });
		scheduler.flush('editor');

		expect(write).toHaveBeenCalledTimes(1);
		expect(write).toHaveBeenCalledWith({ editor: { v: 1 } });

		jest.advanceTimersByTime(500);
		expect(write).toHaveBeenCalledTimes(2);
	});
});
