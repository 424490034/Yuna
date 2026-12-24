/**
 * settingsDomainStore.test — 域 store：切片缓存、按域换引用与稳定回调。
 */

import { createSettingsDomainStore } from '../../../../../../../agent-chat/src/components/settings/settingsDomainStore';
import { createSettingsPageProps } from './helpers/settingsPagePropsFixture';

describe('设置域 store', () => {
	it('无关域写入时保持其他域切片引用不变', () => {
		const base = createSettingsPageProps({ defaultModel: 'model-a' });
		const store = createSettingsDomainStore(base);
		const generalBefore = store.getGeneral();
		const modelsBefore = store.getModels();

		store.publish({ ...base, defaultModel: 'model-b' });

		expect(store.getGeneral()).toBe(generalBefore);
		expect(store.getModels()).not.toBe(modelsBefore);
		expect(store.getModels().defaultModel).toBe('model-b');
	});

	it('目标域写入时切片值同步到最新属性', () => {
		const base = createSettingsPageProps({ startupWindowPreference: 'system' });
		const store = createSettingsDomainStore(base);

		store.publish({ ...base, startupWindowPreference: 'agent' });

		expect(store.getGeneral().startupWindowPreference).toBe('agent');
	});

	it('内联回调经稳定包装后引用跨写入保持不变且调用最新实现', () => {
		const first = jest.fn();
		const second = jest.fn();
		const base = createSettingsPageProps({ onPickDefaultModel: () => first() });
		const store = createSettingsDomainStore(base);
		const before = store.getModels();

		store.publish({ ...base, onPickDefaultModel: () => second() });

		expect(store.getModels()).toBe(before);
		store.getModels().onPickDefaultModel('model-x');
		expect(first).not.toHaveBeenCalled();
		expect(second).toHaveBeenCalledWith();
	});

	it('通知订阅者后按选择器快照变化决定是否更新', () => {
		const base = createSettingsPageProps({ defaultModel: 'model-a' });
		const store = createSettingsDomainStore(base);
		const listener = jest.fn();
		const unsubscribe = store.subscribe(listener);

		store.notify();
		expect(listener).toHaveBeenCalledTimes(1);

		unsubscribe();
		store.notify();
		expect(listener).toHaveBeenCalledTimes(1);
	});
});
