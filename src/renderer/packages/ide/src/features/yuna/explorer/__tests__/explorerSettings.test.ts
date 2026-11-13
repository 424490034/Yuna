/**
 * explorerSettings — 资源管理器视图设置规整测试：
 * 非法类型回落默认值，装饰开关与置灰开关按布尔语义规整。
 */

import {
	DEFAULT_EXPLORER_VIEW_SETTINGS,
	normalizeExplorerViewSettings,
	explorerViewSettingsFromEditorSettings,
} from '../explorerSettings';

describe('normalizeExplorerViewSettings 装饰开关', () => {
	test('缺省时装饰开关取默认值（全开）', () => {
		const s = normalizeExplorerViewSettings(null);
		expect(s.gitDecorationsColors).toBe(true);
		expect(s.gitDecorationsBadges).toBe(true);
		expect(s.excludeGitIgnore).toBe(true);
		expect(s).toEqual({ ...DEFAULT_EXPLORER_VIEW_SETTINGS, fileNestingPatterns: DEFAULT_EXPLORER_VIEW_SETTINGS.fileNestingPatterns });
	});

	test('布尔值正常保留', () => {
		const s = normalizeExplorerViewSettings({ gitDecorationsColors: false, gitDecorationsBadges: false, excludeGitIgnore: false });
		expect(s.gitDecorationsColors).toBe(false);
		expect(s.gitDecorationsBadges).toBe(false);
		expect(s.excludeGitIgnore).toBe(false);
	});

	test('非布尔脏数据回落默认值', () => {
		const src = { gitDecorationsColors: 'yes', gitDecorationsBadges: 0, excludeGitIgnore: null } as unknown as Parameters<
			typeof normalizeExplorerViewSettings
		>[0];
		const s = normalizeExplorerViewSettings(src);
		expect(s.gitDecorationsColors).toBe(true);
		expect(s.gitDecorationsBadges).toBe(true);
		expect(s.excludeGitIgnore).toBe(true);
	});
});

describe('explorerViewSettingsFromEditorSettings 装饰开关映射', () => {
	test('编辑器设置字段映射到视图设置', () => {
		const s = explorerViewSettingsFromEditorSettings({
			explorerGitDecorationsColors: false,
			explorerGitDecorationsBadges: false,
			explorerExcludeGitIgnore: false,
		});
		expect(s.gitDecorationsColors).toBe(false);
		expect(s.gitDecorationsBadges).toBe(false);
		expect(s.excludeGitIgnore).toBe(false);
	});

	test('编辑器设置缺省时回落默认值', () => {
		const s = explorerViewSettingsFromEditorSettings(null);
		expect(s.gitDecorationsColors).toBe(true);
		expect(s.gitDecorationsBadges).toBe(true);
		expect(s.excludeGitIgnore).toBe(true);
	});
});

describe('incrementalNaming 增量命名策略', () => {
	test('缺省与非法值回落 simple', () => {
		expect(normalizeExplorerViewSettings(null).incrementalNaming).toBe('simple');
		const dirty = { incrementalNaming: 'unknown' } as unknown as Parameters<
			typeof normalizeExplorerViewSettings
		>[0];
		expect(normalizeExplorerViewSettings(dirty).incrementalNaming).toBe('simple');
	});

	test('smart 与 disabled 正常保留并可从编辑器设置映射', () => {
		const smart = explorerViewSettingsFromEditorSettings({ explorerIncrementalNaming: 'smart' });
		expect(smart.incrementalNaming).toBe('smart');
		const disabled = explorerViewSettingsFromEditorSettings({ explorerIncrementalNaming: 'disabled' });
		expect(disabled.incrementalNaming).toBe('disabled');
	});
});
