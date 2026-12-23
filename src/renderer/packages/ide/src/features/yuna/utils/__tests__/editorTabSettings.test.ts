import {
	TAB_INTERACTION_SETTINGS_KEY,
	defaultTabInteractionSettings,
	loadTabInteractionSettings,
	normalizeTabInteractionSettings,
	saveTabInteractionSettings,
	type TabInteractionSettings,
} from '../../../../../../agent-chat/src/utils/editorTabSettings';
import { readLocal, resetLocalStoreForTests, writeLocal } from '../../../../../../agent-chat/src/utils/localStore';

describe('editorTabSettings', () => {
	beforeEach(() => {
		resetLocalStoreForTests();
	});

	it('默认值取官方原值：showTabIndex=false wrapTabs=false scrollToSwitchTabs=false doubleClick=off', () => {
		expect(defaultTabInteractionSettings()).toEqual<TabInteractionSettings>({
			showTabIndex: false,
			wrapTabs: false,
			scrollToSwitchTabs: false,
			doubleClickTabToToggleEditorGroupSizes: 'off',
			pinnedTabSizing: 'normal',
		});
	});

	it('save 后 load 返回同构数据（独立存键，不与布局存储共用）', () => {
		const next: TabInteractionSettings = {
			showTabIndex: true,
			wrapTabs: true,
			scrollToSwitchTabs: true,
			doubleClickTabToToggleEditorGroupSizes: 'off',
			pinnedTabSizing: 'shrink',
		};
		saveTabInteractionSettings(next);
		expect(loadTabInteractionSettings()).toEqual(next);
		expect(readLocal(TAB_INTERACTION_SETTINGS_KEY)).not.toBeUndefined();
	});

	it('非法枚举回落默认（normalize）', () => {
		expect(normalizeTabInteractionSettings({ doubleClickTabToToggleEditorGroupSizes: 'maximize' as never }).doubleClickTabToToggleEditorGroupSizes).toBe('off');
	});

	it('持久化脏数据经 load 归一（布尔字段非布尔回落默认）', () => {
		writeLocal(TAB_INTERACTION_SETTINGS_KEY, JSON.stringify({ showTabIndex: 'yes', wrapTabs: 1, scrollToSwitchTabs: true }));
		const loaded = loadTabInteractionSettings();
		expect(loaded.showTabIndex).toBe(false);
		expect(loaded.wrapTabs).toBe(false);
		expect(loaded.scrollToSwitchTabs).toBe(true);
	});

	it('损坏 JSON 回落默认（不抛异常）', () => {
		writeLocal(TAB_INTERACTION_SETTINGS_KEY, '{broken');
		expect(loadTabInteractionSettings()).toEqual(defaultTabInteractionSettings());
	});

	it('无数据回落默认', () => {
		expect(loadTabInteractionSettings()).toEqual(defaultTabInteractionSettings());
	});
});
