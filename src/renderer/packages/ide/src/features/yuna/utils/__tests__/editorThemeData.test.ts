/** editorThemeData 单测：出厂主题数据、外观派生与主题名解析 */
import {
	buildAppearanceEditorThemeData,
	buildVoidThemeData,
	resolveEditorThemeForAppearance,
} from '../../../../../../agent-chat/src/utils/editorThemeData';
import { defaultAppearanceSettingsForScheme } from '../../../../../../agent-chat/src/utils/appearanceSettings';

describe('editorThemeData', () => {
	it('出厂 void 主题：亮暗两档基础与配色正确', () => {
		const light = buildVoidThemeData('light');
		const dark = buildVoidThemeData('dark');
		expect(light.base).toBe('vs');
		expect(dark.base).toBe('vs-dark');
		expect(light.colors['editor.background']).toBe('#f7fafc');
		expect(dark.colors['editor.background']).toBe('#10161b');
	});

	it('外观派生：背景/前景/accent 跟随预设，keyword/tag 取 accent，其余 token 保留基准', () => {
		const appearance = {
			...defaultAppearanceSettingsForScheme('light'),
			themePresetId: 'solarized' as const,
			backgroundColor: '#FDF6E3',
			foregroundColor: '#586E75',
			accentColor: '#268BD2',
		};
		const derived = buildAppearanceEditorThemeData(appearance, 'light');
		expect(derived.base).toBe('vs');
		expect(derived.colors['editor.background']).toBe('#FDF6E3');
		expect(derived.colors['editor.foreground']).toBe('#586E75');
		expect(derived.colors['editorCursor.foreground']).toBe('#268BD2');
		expect(derived.colors['editorBracketHighlight.foreground1']).toBe('#268BD2');
		const keyword = derived.rules.find((r) => r.token === 'keyword');
		const tag = derived.rules.find((r) => r.token === 'tag');
		const str = derived.rules.find((r) => r.token === 'string');
		expect(keyword?.foreground).toBe('268BD2');
		expect(tag?.foreground).toBe('268BD2');
		// string 沿用 void-light 基准配色
		expect(str?.foreground).toBe('1d8f5f');
	});

	it('暗色外观派生：以 void-dark 为基准', () => {
		const appearance = {
			...defaultAppearanceSettingsForScheme('dark'),
			themePresetId: 'nord' as const,
			backgroundColor: '#2E3440',
			foregroundColor: '#ECEFF4',
			accentColor: '#88C0D0',
		};
		const derived = buildAppearanceEditorThemeData(appearance, 'dark');
		expect(derived.base).toBe('vs-dark');
		expect(derived.colors['editor.background']).toBe('#2E3440');
		expect(derived.colors['editorCursor.foreground']).toBe('#88C0D0');
	});

	it('主题名解析：内置默认返回出厂主题，预设返回含哈希的派生主题名且同配置稳定', () => {
		const factory = defaultAppearanceSettingsForScheme('light');
		const factoryResolved = resolveEditorThemeForAppearance(factory, 'light');
		expect(factoryResolved?.name).toBe('void-light');

		const solarized = {
			...factory,
			themePresetId: 'solarized' as const,
			backgroundColor: '#FDF6E3',
			foregroundColor: '#586E75',
			accentColor: '#268BD2',
		};
		const first = resolveEditorThemeForAppearance(solarized, 'light');
		const second = resolveEditorThemeForAppearance(solarized, 'light');
		expect(first?.name).toMatch(/^void-appearance-[0-9a-f]{8}$/);
		expect(first?.name).toBe(second?.name);
		expect(first?.name).not.toBe('void-light');
	});

	it('主题名解析：非内置外观且颜色非法时返回 null（调用方回退出厂主题）', () => {
		const bad = {
			...defaultAppearanceSettingsForScheme('light'),
			themePresetId: 'solarized' as const,
			backgroundColor: '#FDF6E3',
			foregroundColor: '#586E75',
			accentColor: 'not-a-color',
		};
		expect(resolveEditorThemeForAppearance(bad, 'light')).toBeNull();
	});

	it('状态栏色板：暗亮两档均覆盖 noFolderBackground 且不落入官方注册默认紫 #68217A', () => {
		const dark = buildVoidThemeData('dark');
		const light = buildVoidThemeData('light');
		expect(dark.colors['statusBar.noFolderBackground']).toBeDefined();
		expect(light.colors['statusBar.noFolderBackground']).toBeDefined();
		expect(dark.colors['statusBar.noFolderBackground']?.toUpperCase()).not.toBe('#68217A');
		expect(light.colors['statusBar.noFolderBackground']?.toUpperCase()).not.toBe('#68217A');
	});

	it('粘性滚动色板：出厂亮暗两档均定义背景/边框/hover 色', () => {
		const dark = buildVoidThemeData('dark');
		const light = buildVoidThemeData('light');
		expect(dark.colors['editorStickyScroll.background']).toBe('#10161b');
		expect(dark.colors['editorStickyScroll.border']).toBeDefined();
		expect(dark.colors['editorStickyScrollHover.background']).toBe('#1c2a33');
		expect(light.colors['editorStickyScroll.background']).toBe('#f7fafc');
		expect(light.colors['editorStickyScroll.border']).toBeDefined();
		expect(light.colors['editorStickyScrollHover.background']).toBe('#edf5f7');
	});

	it('粘性滚动色板：外观派生主题同样覆盖背景与边框（跟随派生背景）', () => {
		const appearance = {
			...defaultAppearanceSettingsForScheme('light'),
			themePresetId: 'solarized' as const,
			backgroundColor: '#FDF6E3',
			foregroundColor: '#586E75',
			accentColor: '#268BD2',
		};
		const derived = buildAppearanceEditorThemeData(appearance, 'light');
		expect(derived.colors['editorStickyScroll.background']).toBe('#FDF6E3');
		expect(derived.colors['editorStickyScroll.border']).toBeDefined();
	});
});
