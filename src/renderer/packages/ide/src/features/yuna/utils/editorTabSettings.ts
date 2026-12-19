/**
 * editorTabSettings — tab 交互设置项读写（独立存键）。
 *
 * 覆盖：showTabIndex / wrapTabs / scrollToSwitchTabs / doubleClickTabToToggleEditorGroupSizes /
 * pinnedTabSizing，默认值取官方（showTabIndex=false、wrapTabs=false、scrollToSwitchTabs=false、
 * doubleClick=off、pinnedTabSizing=normal）。与布局存储分开持久化，键独立。
 */
import { readLocal, writeLocal } from './localStore';

/** 持久化键（独立于编辑器布局存储） */
export const TAB_INTERACTION_SETTINGS_KEY = 'yuna:editor-tab-interaction-v1';

/** tab 交互设置项 */
export interface TabInteractionSettings {
	/** 标签序号前缀（`N: `） */
	showTabIndex: boolean;
	/** 标签多行换行 */
	wrapTabs: boolean;
	/** 滚轮直接切换标签（关=需按住 Shift） */
	scrollToSwitchTabs: boolean;
	/** 双击已固定标签的行为（off=仅固定语义，无组尺寸副作用） */
	doubleClickTabToToggleEditorGroupSizes: 'off';
	/** 固定标签尺寸策略（设置 UI 接入，渲染由域 B 提供） */
	pinnedTabSizing: 'normal' | 'compact' | 'shrink';
}

/** 默认值（官方原值） */
export function defaultTabInteractionSettings(): TabInteractionSettings {
	return {
		showTabIndex: false,
		wrapTabs: false,
		scrollToSwitchTabs: false,
		doubleClickTabToToggleEditorGroupSizes: 'off',
		pinnedTabSizing: 'normal',
	};
}

/** 枚举合法值集合 */
const PINNED_TAB_SIZING_VALUES = ['normal', 'compact', 'shrink'] as const;

/**
 * 归一化设置：布尔字段非布尔回落默认，枚举非法值回落默认。
 * 防历史脏数据让开关/下拉渲染空白。
 */
export function normalizeTabInteractionSettings(
	loaded: Partial<TabInteractionSettings> | null | undefined
): TabInteractionSettings {
	const defaults = defaultTabInteractionSettings();
	const src = loaded ?? {};
	// info 枚举归一：非法值回落默认
	const pinnedTabSizing = PINNED_TAB_SIZING_VALUES.includes(src.pinnedTabSizing as (typeof PINNED_TAB_SIZING_VALUES)[number])
		? (src.pinnedTabSizing as TabInteractionSettings['pinnedTabSizing'])
		: defaults.pinnedTabSizing;
	return {
		showTabIndex: typeof src.showTabIndex === 'boolean' ? src.showTabIndex : defaults.showTabIndex,
		wrapTabs: typeof src.wrapTabs === 'boolean' ? src.wrapTabs : defaults.wrapTabs,
		scrollToSwitchTabs:
			typeof src.scrollToSwitchTabs === 'boolean' ? src.scrollToSwitchTabs : defaults.scrollToSwitchTabs,
		doubleClickTabToToggleEditorGroupSizes: defaults.doubleClickTabToToggleEditorGroupSizes,
		pinnedTabSizing,
	};
}

/** 读取设置（缺失/损坏回落默认） */
export function loadTabInteractionSettings(): TabInteractionSettings {
	try {
		const raw = readLocal(TAB_INTERACTION_SETTINGS_KEY);
		if (!raw) {
			return defaultTabInteractionSettings();
		}
		return normalizeTabInteractionSettings(JSON.parse(raw) as Partial<TabInteractionSettings>);
	} catch {
		return defaultTabInteractionSettings();
	}
}

/** 设置变更事件名（同窗口宿主订阅后重读，保持 tab 栏与设置卡同口径） */
export const TAB_INTERACTION_SETTINGS_CHANGED_EVENT = 'yuna:editor-tab-interaction-changed';

/** 写入设置（localStore 自带防抖回写主进程；同步派发变更事件） */
export function saveTabInteractionSettings(settings: TabInteractionSettings): void {
	writeLocal(TAB_INTERACTION_SETTINGS_KEY, JSON.stringify(normalizeTabInteractionSettings(settings)));
	try {
		window.dispatchEvent(new Event(TAB_INTERACTION_SETTINGS_CHANGED_EVENT));
	} catch {
		/* 非浏览器环境（测试）忽略事件派发 */
	}
}
