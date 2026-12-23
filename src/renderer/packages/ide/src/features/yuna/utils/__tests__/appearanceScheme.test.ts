/** appearanceScheme 单测：方案切换后内联变量必须与目标方案一致，杜绝属性/变量错配 */
import {
	applyAppearanceSettingsToDom,
	applyThemePresetToAppearance,
	BUILTIN_COLOR_SCHEME_APPEARANCE,
	defaultAppearanceSettingsForScheme,
	type AppAppearanceSettings,
} from '../../../../../../agent-chat/src/utils/appearanceSettings';
import { resolveAppearanceForScheme } from '../appearanceScheme';

/** 读取根节点内联变量 */
function rootVar(name: string): string {
	return document.documentElement.style.getPropertyValue(name);
}

/** 构造指定预设与方案的完整外观 */
function presetAppearance(presetId: 'solarized', scheme: 'light' | 'dark'): AppAppearanceSettings {
	return applyThemePresetToAppearance(defaultAppearanceSettingsForScheme(scheme), presetId, scheme);
}

/** 构造自定义外观（配色不落入任何内置种子） */
function customAppearance(backgroundColor: string): AppAppearanceSettings {
	return {
		...defaultAppearanceSettingsForScheme('dark'),
		themePresetId: 'custom',
		backgroundColor,
		foregroundColor: '#FEDCBA',
		accentColor: '#0F0F0F',
		contrast: 50,
		translucentSidebar: false,
	};
}

beforeEach(() => {
	document.documentElement.removeAttribute('style');
	document.documentElement.removeAttribute('data-color-scheme');
});

describe('resolveAppearanceForScheme', () => {
	it('light→dark：预设配色按暗色重算并写入暗色内联变量', () => {
		const light = presetAppearance('solarized', 'light');
		const target = resolveAppearanceForScheme(light, 'dark');
		expect(target.backgroundColor).toBe('#002B36');
		applyAppearanceSettingsToDom(target, 'dark');
		expect(rootVar('--void-bg-0')).toBe('#002B36');
		expect(rootVar('--void-bg-0')).not.toBe('#FDF6E3');
	});

	it('dark→light：预设配色按亮色重算并写入亮色内联变量', () => {
		const dark = presetAppearance('solarized', 'dark');
		const target = resolveAppearanceForScheme(dark, 'light');
		expect(target.backgroundColor).toBe('#FDF6E3');
		applyAppearanceSettingsToDom(target, 'light');
		expect(rootVar('--void-bg-0')).toBe('#FDF6E3');
		expect(rootVar('--void-bg-0')).not.toBe('#002B36');
	});

	it('冷启动 stored=dark、DOM 初始为 light 预设：首帧即修正为暗色', () => {
		document.documentElement.setAttribute('data-color-scheme', 'light');
		const stored = presetAppearance('solarized', 'light');
		const target = resolveAppearanceForScheme(stored, 'dark');
		applyAppearanceSettingsToDom(target, 'dark');
		expect(target.backgroundColor).toBe('#002B36');
		expect(rootVar('--void-bg-0')).toBe('#002B36');
	});

	it('自定义配色且不满足迁移门槛：保留原色，不回落也不写成其它方案内置色', () => {
		const custom = customAppearance('#123456');
		const target = resolveAppearanceForScheme(custom, 'dark');
		expect(target).toBe(custom);
		applyAppearanceSettingsToDom(target, 'dark');
		expect(rootVar('--void-bg-0')).toBe('#123456');
		expect(rootVar('--void-bg-0')).not.toBe(BUILTIN_COLOR_SCHEME_APPEARANCE.dark.backgroundColor);
	});

	it('自定义配色等于相反方案内置色：按迁移门槛改为目标方案内置色并回落到 CSS 主题', () => {
		const custom: AppAppearanceSettings = {
			...defaultAppearanceSettingsForScheme('light'),
			themePresetId: 'custom',
		};
		const target = resolveAppearanceForScheme(custom, 'dark');
		expect(target.themePresetId).toBe('yuna');
		expect(target.backgroundColor).toBe(BUILTIN_COLOR_SCHEME_APPEARANCE.dark.backgroundColor);
		applyAppearanceSettingsToDom(target, 'dark');
		// info 内置配色清除内联覆盖，由 theme-dark.css 接管
		expect(rootVar('--void-bg-0')).toBe('');
	});

	it('与当前方案一致的预设外观返回同一引用，避免稳定态反复回写', () => {
		const dark = presetAppearance('solarized', 'dark');
		expect(resolveAppearanceForScheme(dark, 'dark')).toBe(dark);
	});
});
