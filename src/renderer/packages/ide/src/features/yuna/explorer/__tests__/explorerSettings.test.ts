/**
 * explorerSettings — 资源管理器视图设置规整测试：
 * 非法类型回落默认值，装饰开关与置灰开关按布尔语义规整。
 */

import {
	DEFAULT_EXPLORER_VIEW_SETTINGS,
	normalizeExplorerViewSettings,
	explorerViewSettingsFromEditorSettings,
} from '../../../../../../agent-chat/src/explorer/explorerSettings';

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

describe('新增设置项默认值', () => {
	test('缺省时取默认值', () => {
		const s = normalizeExplorerViewSettings(null);
		expect(s.openEditorsMinVisible).toBe(0);
		expect(s.confirmPasteNative).toBe(true);
		expect(s.enableUndo).toBe(true);
		expect(s.confirmUndo).toBe('default');
		expect(s.expandSingleFolderWorkspaces).toBe(true);
		expect(s.autoOpenDroppedFile).toBe(true);
		expect(s.copyPathSeparator).toBe('auto');
		expect(s.copyRelativePathSeparator).toBe('auto');
		expect(s.filesEnableTrash).toBe(true);
		expect(s.readonlyInclude).toEqual([]);
		expect(s.readonlyExclude).toEqual([]);
		expect(s.treeIndent).toBe(8);
		expect(s.renderIndentGuides).toBe('onHover');
	});

	test('合法取值正常保留', () => {
		const s = normalizeExplorerViewSettings({
			openEditorsMinVisible: 5,
			confirmPasteNative: false,
			enableUndo: false,
			confirmUndo: 'verbose',
			expandSingleFolderWorkspaces: false,
			autoOpenDroppedFile: false,
			copyPathSeparator: '/',
			copyRelativePathSeparator: '\\',
			filesEnableTrash: false,
			readonlyInclude: ['**/vendor/**'],
			readonlyExclude: ['**/vendor/local/**'],
			treeIndent: 24,
			renderIndentGuides: 'always',
		});
		expect(s.openEditorsMinVisible).toBe(5);
		expect(s.confirmPasteNative).toBe(false);
		expect(s.enableUndo).toBe(false);
		expect(s.confirmUndo).toBe('verbose');
		expect(s.expandSingleFolderWorkspaces).toBe(false);
		expect(s.autoOpenDroppedFile).toBe(false);
		expect(s.copyPathSeparator).toBe('/');
		expect(s.copyRelativePathSeparator).toBe('\\');
		expect(s.filesEnableTrash).toBe(false);
		expect(s.readonlyInclude).toEqual(['**/vendor/**']);
		expect(s.readonlyExclude).toEqual(['**/vendor/local/**']);
		expect(s.treeIndent).toBe(24);
		expect(s.renderIndentGuides).toBe('always');
	});

	test('非法枚举与类型回落默认值', () => {
		const dirty = {
			confirmUndo: 'unknown',
			copyPathSeparator: 'slash',
			copyRelativePathSeparator: 0,
			renderIndentGuides: 'sometimes',
			confirmPasteNative: 'yes',
			enableUndo: 1,
			filesEnableTrash: null,
			readonlyInclude: 'nope',
			readonlyExclude: [1, '  ', '**/*.lock'],
		} as unknown as Parameters<typeof normalizeExplorerViewSettings>[0];
		const s = normalizeExplorerViewSettings(dirty);
		expect(s.confirmUndo).toBe('default');
		expect(s.copyPathSeparator).toBe('auto');
		expect(s.copyRelativePathSeparator).toBe('auto');
		expect(s.renderIndentGuides).toBe('onHover');
		expect(s.confirmPasteNative).toBe(true);
		expect(s.enableUndo).toBe(true);
		expect(s.filesEnableTrash).toBe(true);
		expect(s.readonlyInclude).toEqual([]);
		expect(s.readonlyExclude).toEqual(['**/*.lock']);
	});

	test('数字项夹取范围并对齐整数', () => {
		const low = normalizeExplorerViewSettings({ openEditorsMinVisible: -5, treeIndent: 1 });
		expect(low.openEditorsMinVisible).toBe(0);
		expect(low.treeIndent).toBe(4);
		const high = normalizeExplorerViewSettings({ openEditorsMinVisible: 99, treeIndent: 99 });
		expect(high.openEditorsMinVisible).toBe(20);
		expect(high.treeIndent).toBe(40);
		const rounded = normalizeExplorerViewSettings({ openEditorsMinVisible: 3.6, treeIndent: 10.4 });
		expect(rounded.openEditorsMinVisible).toBe(4);
		expect(rounded.treeIndent).toBe(10);
		const dirty = { openEditorsMinVisible: Number.NaN, treeIndent: 'wide' } as unknown as Parameters<
			typeof normalizeExplorerViewSettings
		>[0];
		const s = normalizeExplorerViewSettings(dirty);
		expect(s.openEditorsMinVisible).toBe(0);
		expect(s.treeIndent).toBe(8);
	});
});

describe('新增设置项编辑器设置映射', () => {
	test('编辑器设置字段映射到视图设置', () => {
		const s = explorerViewSettingsFromEditorSettings({
			explorerOpenEditorsMinVisible: 3,
			explorerConfirmPasteNative: false,
			explorerEnableUndo: false,
			explorerConfirmUndo: 'light',
			explorerExpandSingleFolderWorkspaces: false,
			explorerAutoOpenDroppedFile: false,
			explorerCopyPathSeparator: '/',
			explorerCopyRelativePathSeparator: '\\',
			filesEnableTrash: false,
			filesReadonlyInclude: ['**/dist/**'],
			filesReadonlyExclude: ['**/dist/dev/**'],
			workbenchTreeIndent: 16,
			workbenchTreeRenderIndentGuides: 'none',
		});
		expect(s.openEditorsMinVisible).toBe(3);
		expect(s.confirmPasteNative).toBe(false);
		expect(s.enableUndo).toBe(false);
		expect(s.confirmUndo).toBe('light');
		expect(s.expandSingleFolderWorkspaces).toBe(false);
		expect(s.autoOpenDroppedFile).toBe(false);
		expect(s.copyPathSeparator).toBe('/');
		expect(s.copyRelativePathSeparator).toBe('\\');
		expect(s.filesEnableTrash).toBe(false);
		expect(s.readonlyInclude).toEqual(['**/dist/**']);
		expect(s.readonlyExclude).toEqual(['**/dist/dev/**']);
		expect(s.treeIndent).toBe(16);
		expect(s.renderIndentGuides).toBe('none');
	});
});
