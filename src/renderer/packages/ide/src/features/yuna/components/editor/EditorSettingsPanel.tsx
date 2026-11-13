import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { VoidSelect } from '../common/VoidSelect';
import {
	DEFAULT_FILE_NESTING_PATTERNS,
	formatFileNestingPatterns,
	parseFileNestingPatterns,
	type ExplorerAutoRevealMode,
} from '../../explorer/explorerSettings';
import {
	DEFAULT_AUTO_REVEAL_EXCLUDE,
	formatGlobList,
	parseGlobList,
} from '../../../../../../../../shared/ide/explorerGlob';
import type { IncrementalNamingMode } from '../../../../../../../../shared/ide/incrementalNaming';

export type EditorSettings = {
	tabSize: number;
	insertSpaces: boolean;
	wordWrap: 'off' | 'on' | 'wordWrapColumn' | 'bounded';
	fontSize: number;
	fontFamily: string;
	lineNumbers: 'on' | 'off' | 'relative';
	minimap: boolean;
	bracketPairColorization: boolean;
	cursorStyle: 'line' | 'block' | 'underline';
	smoothScrolling: boolean;
	renderWhitespace: 'none' | 'boundary' | 'all';
	formatOnSave: boolean;
	autoSave: 'off' | 'afterDelay' | 'onFocusChange';
	/** 行尾 blame 注释（作者/摘要短标 + hover 完整信息） */
	blameEnabled: boolean;
	/** 标签显示模式（multiple/single/none） */
	showTabs: 'multiple' | 'single' | 'none';
	/** 标签尺寸策略（fit/shrink/fixed） */
	tabSizing: 'fit' | 'shrink' | 'fixed';
	/** 固定标签尺寸下限（px） */
	tabSizingFixedMinWidth: number;
	/** 固定标签尺寸上限（px） */
	tabSizingFixedMaxWidth: number;
	/** 脏标签着色高亮 */
	highlightModifiedTabs: boolean;
	/** 标签关闭按钮位置（left/right） */
	tabActionLocation: 'left' | 'right';
	/** 预览态编辑器（新开替换预览标签） */
	enablePreview: boolean;
	/** 默认拆分方向（right/down） */
	openSideBySideDirection: 'right' | 'down';
	/** 拆分尺寸策略（auto/distribute/split） */
	splitSizing: 'auto' | 'distribute' | 'split';
	/** 关闭组内最后一个编辑器后自动移除空组 */
	closeEmptyGroups: boolean;
	/** 编辑器激活文件时资源管理器自动定位选中（explorer.autoReveal） */
	explorerAutoReveal: ExplorerAutoRevealMode;
	/** 自动定位排除（explorer.autoRevealExclude） */
	explorerAutoRevealExclude: string[];
	/** 自定义隐藏项（files.exclude） */
	explorerFilesExcludePatterns: string[];
	/** 压缩单链目录（explorer.compactFolders） */
	explorerCompactFolders: boolean;
	/** 打开文件方式（workbench.list.openMode） */
	explorerOpenMode: 'singleClick' | 'doubleClick';
	/** 展开文件夹方式（workbench.tree.expandMode） */
	explorerExpandMode: 'singleClick' | 'doubleClick';
	/** 排序方向反转（explorer.sortOrderReverse） */
	explorerSortOrderReverse: boolean;
	/** 删除确认（explorer.confirmDelete） */
	explorerConfirmDelete: boolean;
	/** 拖放确认（explorer.confirmDragAndDrop） */
	explorerConfirmDragAndDrop: boolean;
	/** 启用拖放（explorer.enableDragAndDrop） */
	explorerEnableDragAndDrop: boolean;
	/** 文件嵌套（explorer.fileNesting.enabled） */
	explorerFileNesting: boolean;
	/** 文件嵌套默认展开（explorer.fileNesting.expand） */
	explorerFileNestingExpand: boolean;
	/** 文件嵌套规则（explorer.fileNesting.patterns） */
	explorerFileNestingPatterns: Record<string, string>;
	/** 已打开的编辑器分节可见 */
	explorerOpenEditorsVisible: boolean;
	/** 已打开的编辑器最小可见行数（0 = 不限制） */
	explorerOpenEditorsMinVisible: number;
	/** 粘贴系统剪贴板文件前确认 */
	explorerConfirmPasteNative: boolean;
	/** 启用资源管理器撤销/重做 */
	explorerEnableUndo: boolean;
	/** 撤销确认级别 */
	explorerConfirmUndo: 'verbose' | 'default' | 'light';
	/** 单文件夹工作区首次加载自动展开 */
	explorerExpandSingleFolderWorkspaces: boolean;
	/** 拖入单个文件后自动打开 */
	explorerAutoOpenDroppedFile: boolean;
	/** 复制路径分隔符 */
	explorerCopyPathSeparator: 'auto' | '/' | '\\';
	/** 复制相对路径分隔符 */
	explorerCopyRelativePathSeparator: 'auto' | '/' | '\\';
	/** 删除时使用回收站（关闭则永久删除） */
	filesEnableTrash: boolean;
	/** 只读 glob（命中路径在树中标记只读） */
	filesReadonlyInclude: string[];
	/** 只读豁免 glob */
	filesReadonlyExclude: string[];
	/** 树缩进像素 */
	workbenchTreeIndent: number;
	/** 缩进参考线模式 */
	workbenchTreeRenderIndentGuides: 'always' | 'onHover' | 'none';
	/** git 装饰着色开关（文件/目录名的 git 状态色） */
	explorerGitDecorationsColors: boolean;
	/** git 装饰徽标开关（字母徽标与目录气泡） */
	explorerGitDecorationsBadges: boolean;
	/** .gitignore 置灰显示开关 */
	explorerExcludeGitIgnore: boolean;
	/** 树查找模式（workbench.list.defaultFindMode） */
	explorerFindMode: 'highlight' | 'filter';
	/** 树查找匹配类型（workbench.list.defaultFindMatchType） */
	explorerFindMatchType: 'fuzzy' | 'contiguous';
	/** 重名增量命名策略（explorer.incrementalNaming） */
	explorerIncrementalNaming: IncrementalNamingMode;
	/** 切组/切页恢复视图态（滚动/光标/折叠） */
	restoreViewState: boolean;
	/** diff 对比视图布局：并排（true）/内联单栏（false） */
	diffRenderSideBySide: boolean;
	/** diff 忽略首尾空白差异（true=不显示空白差异） */
	diffIgnoreTrimWhitespace: boolean;
	/** diff 显示移动的代码块（相似行移动检测） */
	diffShowMoves: boolean;
	/** diff 折叠未更改的区域 */
	diffHideUnchangedRegions: boolean;
	/** 编辑器顶部痕迹导航（面包屑行）显示 */
	breadcrumbsEnabled: boolean;
	/** 粘性滚动：滚动时当前作用域头（函数/类声明行）悬浮在编辑器顶部 */
	stickyScroll: boolean;
	/** 粘性滚动最大悬浮层数（1~20，默认 5） */
	stickyScrollMaxLineCount: number;
	/** 设置数据修订号（加载迁移标记，UI 不展示；历史数据缺省视为 1） */
	settingsRev: number;
};

export const defaultEditorSettings = (): EditorSettings => ({
	tabSize: 4,
	insertSpaces: false,
	wordWrap: 'off',
	fontSize: 14,
	fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Courier New', monospace",
	lineNumbers: 'on',
	minimap: true,
	bracketPairColorization: true,
	cursorStyle: 'line',
	smoothScrolling: true,
	renderWhitespace: 'none',
	formatOnSave: false,
	autoSave: 'off',
	blameEnabled: true,
	showTabs: 'multiple',
	tabSizing: 'fit',
	tabSizingFixedMinWidth: 50,
	tabSizingFixedMaxWidth: 160,
	highlightModifiedTabs: false,
	tabActionLocation: 'right',
	enablePreview: true,
	openSideBySideDirection: 'right',
	splitSizing: 'auto',
	closeEmptyGroups: true,
	explorerAutoReveal: 'on',
	explorerAutoRevealExclude: [...DEFAULT_AUTO_REVEAL_EXCLUDE],
	explorerFilesExcludePatterns: [],
	explorerCompactFolders: true,
	explorerOpenMode: 'singleClick',
	explorerExpandMode: 'singleClick',
	explorerSortOrderReverse: false,
	explorerConfirmDelete: true,
	explorerConfirmDragAndDrop: true,
	explorerEnableDragAndDrop: true,
	explorerFileNesting: false,
	explorerFileNestingExpand: true,
	explorerFileNestingPatterns: DEFAULT_FILE_NESTING_PATTERNS,
	explorerOpenEditorsVisible: true,
	explorerOpenEditorsMinVisible: 0,
	explorerConfirmPasteNative: true,
	explorerEnableUndo: true,
	explorerConfirmUndo: 'default',
	explorerExpandSingleFolderWorkspaces: true,
	explorerAutoOpenDroppedFile: true,
	explorerCopyPathSeparator: 'auto',
	explorerCopyRelativePathSeparator: 'auto',
	filesEnableTrash: true,
	filesReadonlyInclude: [],
	filesReadonlyExclude: [],
	workbenchTreeIndent: 8,
	workbenchTreeRenderIndentGuides: 'onHover',
	explorerGitDecorationsColors: true,
	explorerGitDecorationsBadges: true,
	explorerExcludeGitIgnore: true,
	explorerFindMode: 'highlight',
	explorerFindMatchType: 'fuzzy',
	explorerIncrementalNaming: 'simple',
	restoreViewState: true,
	diffRenderSideBySide: false,
	diffIgnoreTrimWhitespace: true,
	diffShowMoves: false,
	diffHideUnchangedRegions: false,
	breadcrumbsEnabled: true,
	stickyScroll: false,
	stickyScrollMaxLineCount: 5,
	settingsRev: EDITOR_SETTINGS_REV,
});

/** 编辑器设置当前数据修订号（加载迁移标记携带值；历史数据缺省视为 1） */
export const EDITOR_SETTINGS_REV = 2;

/** 枚举型设置项的合法取值集合（持久化值不在集合内时统一回落默认） */
const EDITOR_SETTINGS_ENUMS = {
	wordWrap: ['off', 'on', 'wordWrapColumn', 'bounded'],
	lineNumbers: ['on', 'off', 'relative'],
	renderWhitespace: ['none', 'boundary', 'all'],
	cursorStyle: ['line', 'block', 'underline'],
	autoSave: ['off', 'afterDelay', 'onFocusChange'],
	showTabs: ['multiple', 'single', 'none'],
	tabSizing: ['fit', 'shrink', 'fixed'],
	tabActionLocation: ['left', 'right'],
	openSideBySideDirection: ['right', 'down'],
	splitSizing: ['auto', 'distribute', 'split'],
	explorerOpenMode: ['singleClick', 'doubleClick'],
	explorerExpandMode: ['singleClick', 'doubleClick'],
	explorerFindMode: ['highlight', 'filter'],
	explorerFindMatchType: ['fuzzy', 'contiguous'],
	explorerIncrementalNaming: ['simple', 'smart', 'disabled'],
	explorerAutoReveal: ['off', 'on', 'focusNoScroll'],
	explorerConfirmUndo: ['verbose', 'default', 'light'],
	explorerCopyPathSeparator: ['auto', '/', '\\'],
	explorerCopyRelativePathSeparator: ['auto', '/', '\\'],
	workbenchTreeRenderIndentGuides: ['always', 'onHover', 'none'],
} as const satisfies Partial<Record<keyof EditorSettings, readonly string[]>>;

/** 归一化单个枚举型设置项：非法值回落默认取值 */
function normalizeEditorEnum<K extends keyof typeof EDITOR_SETTINGS_ENUMS>(
	key: K,
	value: unknown,
	fallback: EditorSettings[K]
): EditorSettings[K] {
	// info wordWrap 历史脏数据为布尔（true=开启换行），按语义映射回字符串枚举
	if (key === 'wordWrap' && typeof value === 'boolean') {
		return (value ? 'on' : 'off') as EditorSettings[K];
	}
	// info explorerAutoReveal 历史数据为布尔（true=开启自动定位），映射到三态字符串
	if (key === 'explorerAutoReveal' && typeof value === 'boolean') {
		return (value ? 'on' : 'off') as EditorSettings[K];
	}
	if (typeof value === 'string' && (EDITOR_SETTINGS_ENUMS[key] as readonly string[]).includes(value)) {
		return value as EditorSettings[K];
	}
	return fallback;
}

/** 归一化数值型设置项：非有限数或越界值回落默认取值 */
function normalizeEditorNumber(value: unknown, fallback: number, min: number, max: number): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return fallback;
	}
	if (value < min || value > max) {
		return fallback;
	}
	return value;
}

/** 夹取数值型设置项：非有限数回落默认，其余取整并夹取到范围内 */
function clampEditorNumber(value: unknown, fallback: number, min: number, max: number): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return fallback;
	}
	return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * 归一化编辑器设置（不含修订号迁移语义）：
 * 枚举项非法值回落默认、数值项越界回落默认、布尔项非布尔回落默认。
 * 目的：历史脏数据（如布尔型 wordWrap）落到下拉框/开关上会渲染空白或状态不一致，
 * 归一后下拉框始终有可选项、开关态与 aria-checked 保持一致。
 */
export function normalizeEditorSettings(loaded: Partial<EditorSettings> | null | undefined): EditorSettings {
	const defaults = defaultEditorSettings();
	const next: EditorSettings = { ...defaults, ...(loaded ?? {}) };

	// info 枚举项归一化
	next.wordWrap = normalizeEditorEnum('wordWrap', next.wordWrap, defaults.wordWrap);
	next.lineNumbers = normalizeEditorEnum('lineNumbers', next.lineNumbers, defaults.lineNumbers);
	next.renderWhitespace = normalizeEditorEnum('renderWhitespace', next.renderWhitespace, defaults.renderWhitespace);
	next.cursorStyle = normalizeEditorEnum('cursorStyle', next.cursorStyle, defaults.cursorStyle);
	next.autoSave = normalizeEditorEnum('autoSave', next.autoSave, defaults.autoSave);
	next.showTabs = normalizeEditorEnum('showTabs', next.showTabs, defaults.showTabs);
	next.tabSizing = normalizeEditorEnum('tabSizing', next.tabSizing, defaults.tabSizing);
	next.tabActionLocation = normalizeEditorEnum('tabActionLocation', next.tabActionLocation, defaults.tabActionLocation);
	next.openSideBySideDirection = normalizeEditorEnum(
		'openSideBySideDirection',
		next.openSideBySideDirection,
		defaults.openSideBySideDirection
	);
	next.splitSizing = normalizeEditorEnum('splitSizing', next.splitSizing, defaults.splitSizing);
	next.explorerOpenMode = normalizeEditorEnum('explorerOpenMode', next.explorerOpenMode, defaults.explorerOpenMode);
	next.explorerAutoReveal = normalizeEditorEnum('explorerAutoReveal', next.explorerAutoReveal, defaults.explorerAutoReveal);
	next.explorerExpandMode = normalizeEditorEnum('explorerExpandMode', next.explorerExpandMode, defaults.explorerExpandMode);
	next.explorerFindMode = normalizeEditorEnum('explorerFindMode', next.explorerFindMode, defaults.explorerFindMode);
	next.explorerFindMatchType = normalizeEditorEnum(
		'explorerFindMatchType',
		next.explorerFindMatchType,
		defaults.explorerFindMatchType
	);
	next.explorerIncrementalNaming = normalizeEditorEnum(
		'explorerIncrementalNaming',
		next.explorerIncrementalNaming,
		defaults.explorerIncrementalNaming
	);
	next.explorerConfirmUndo = normalizeEditorEnum('explorerConfirmUndo', next.explorerConfirmUndo, defaults.explorerConfirmUndo);
	next.explorerCopyPathSeparator = normalizeEditorEnum(
		'explorerCopyPathSeparator',
		next.explorerCopyPathSeparator,
		defaults.explorerCopyPathSeparator
	);
	next.explorerCopyRelativePathSeparator = normalizeEditorEnum(
		'explorerCopyRelativePathSeparator',
		next.explorerCopyRelativePathSeparator,
		defaults.explorerCopyRelativePathSeparator
	);
	next.workbenchTreeRenderIndentGuides = normalizeEditorEnum(
		'workbenchTreeRenderIndentGuides',
		next.workbenchTreeRenderIndentGuides,
		defaults.workbenchTreeRenderIndentGuides
	);

	// info 数值项归一化：非有限数或越界值回落默认，避免输入框出现非法值
	next.fontSize = normalizeEditorNumber(next.fontSize, defaults.fontSize, 8, 32);
	next.tabSize = normalizeEditorNumber(next.tabSize, defaults.tabSize, 1, 16);
	next.tabSizingFixedMinWidth = normalizeEditorNumber(next.tabSizingFixedMinWidth, defaults.tabSizingFixedMinWidth, 20, 400);
	next.tabSizingFixedMaxWidth = normalizeEditorNumber(next.tabSizingFixedMaxWidth, defaults.tabSizingFixedMaxWidth, 20, 600);
	next.stickyScrollMaxLineCount = normalizeEditorNumber(next.stickyScrollMaxLineCount, defaults.stickyScrollMaxLineCount, 1, 20);
	next.explorerOpenEditorsMinVisible = clampEditorNumber(
		next.explorerOpenEditorsMinVisible,
		defaults.explorerOpenEditorsMinVisible,
		0,
		20
	);
	next.workbenchTreeIndent = clampEditorNumber(next.workbenchTreeIndent, defaults.workbenchTreeIndent, 4, 40);

	// info 布尔项归一化：非布尔值回落默认，避免开关态与 aria-checked 不一致
	next.insertSpaces = typeof next.insertSpaces === 'boolean' ? next.insertSpaces : defaults.insertSpaces;
	next.minimap = typeof next.minimap === 'boolean' ? next.minimap : defaults.minimap;
	next.bracketPairColorization =
		typeof next.bracketPairColorization === 'boolean' ? next.bracketPairColorization : defaults.bracketPairColorization;
	next.smoothScrolling = typeof next.smoothScrolling === 'boolean' ? next.smoothScrolling : defaults.smoothScrolling;
	next.formatOnSave = typeof next.formatOnSave === 'boolean' ? next.formatOnSave : defaults.formatOnSave;
	next.blameEnabled = typeof next.blameEnabled === 'boolean' ? next.blameEnabled : defaults.blameEnabled;
	next.highlightModifiedTabs =
		typeof next.highlightModifiedTabs === 'boolean' ? next.highlightModifiedTabs : defaults.highlightModifiedTabs;
	next.enablePreview = typeof next.enablePreview === 'boolean' ? next.enablePreview : defaults.enablePreview;
	next.closeEmptyGroups = typeof next.closeEmptyGroups === 'boolean' ? next.closeEmptyGroups : defaults.closeEmptyGroups;
	next.explorerAutoRevealExclude = Array.isArray(next.explorerAutoRevealExclude)
		? next.explorerAutoRevealExclude.filter((p): p is string => typeof p === 'string' && p.trim() !== '')
		: [...defaults.explorerAutoRevealExclude];
	next.explorerFilesExcludePatterns = Array.isArray(next.explorerFilesExcludePatterns)
		? next.explorerFilesExcludePatterns.filter((p): p is string => typeof p === 'string' && p.trim() !== '')
		: [...defaults.explorerFilesExcludePatterns];
	next.explorerCompactFolders =
		typeof next.explorerCompactFolders === 'boolean' ? next.explorerCompactFolders : defaults.explorerCompactFolders;
	next.explorerSortOrderReverse =
		typeof next.explorerSortOrderReverse === 'boolean' ? next.explorerSortOrderReverse : defaults.explorerSortOrderReverse;
	next.explorerConfirmDelete =
		typeof next.explorerConfirmDelete === 'boolean' ? next.explorerConfirmDelete : defaults.explorerConfirmDelete;
	next.explorerConfirmDragAndDrop =
		typeof next.explorerConfirmDragAndDrop === 'boolean' ? next.explorerConfirmDragAndDrop : defaults.explorerConfirmDragAndDrop;
	next.explorerEnableDragAndDrop =
		typeof next.explorerEnableDragAndDrop === 'boolean' ? next.explorerEnableDragAndDrop : defaults.explorerEnableDragAndDrop;
	next.explorerFileNesting =
		typeof next.explorerFileNesting === 'boolean' ? next.explorerFileNesting : defaults.explorerFileNesting;
	next.explorerFileNestingExpand =
		typeof next.explorerFileNestingExpand === 'boolean' ? next.explorerFileNestingExpand : defaults.explorerFileNestingExpand;
	next.explorerOpenEditorsVisible =
		typeof next.explorerOpenEditorsVisible === 'boolean' ? next.explorerOpenEditorsVisible : defaults.explorerOpenEditorsVisible;
	next.explorerConfirmPasteNative =
		typeof next.explorerConfirmPasteNative === 'boolean'
			? next.explorerConfirmPasteNative
			: defaults.explorerConfirmPasteNative;
	next.explorerEnableUndo =
		typeof next.explorerEnableUndo === 'boolean' ? next.explorerEnableUndo : defaults.explorerEnableUndo;
	next.explorerExpandSingleFolderWorkspaces =
		typeof next.explorerExpandSingleFolderWorkspaces === 'boolean'
			? next.explorerExpandSingleFolderWorkspaces
			: defaults.explorerExpandSingleFolderWorkspaces;
	next.explorerAutoOpenDroppedFile =
		typeof next.explorerAutoOpenDroppedFile === 'boolean'
			? next.explorerAutoOpenDroppedFile
			: defaults.explorerAutoOpenDroppedFile;
	next.filesEnableTrash =
		typeof next.filesEnableTrash === 'boolean' ? next.filesEnableTrash : defaults.filesEnableTrash;
	next.filesReadonlyInclude = Array.isArray(next.filesReadonlyInclude)
		? next.filesReadonlyInclude.filter((p): p is string => typeof p === 'string' && p.trim() !== '')
		: [...defaults.filesReadonlyInclude];
	next.filesReadonlyExclude = Array.isArray(next.filesReadonlyExclude)
		? next.filesReadonlyExclude.filter((p): p is string => typeof p === 'string' && p.trim() !== '')
		: [...defaults.filesReadonlyExclude];
	next.explorerGitDecorationsColors =
		typeof next.explorerGitDecorationsColors === 'boolean'
			? next.explorerGitDecorationsColors
			: defaults.explorerGitDecorationsColors;
	next.explorerGitDecorationsBadges =
		typeof next.explorerGitDecorationsBadges === 'boolean'
			? next.explorerGitDecorationsBadges
			: defaults.explorerGitDecorationsBadges;
	next.explorerExcludeGitIgnore =
		typeof next.explorerExcludeGitIgnore === 'boolean' ? next.explorerExcludeGitIgnore : defaults.explorerExcludeGitIgnore;
	next.explorerFileNestingPatterns =
		next.explorerFileNestingPatterns && typeof next.explorerFileNestingPatterns === 'object'
			? next.explorerFileNestingPatterns
			: defaults.explorerFileNestingPatterns;
	next.restoreViewState = typeof next.restoreViewState === 'boolean' ? next.restoreViewState : defaults.restoreViewState;
	next.diffRenderSideBySide =
		typeof next.diffRenderSideBySide === 'boolean' ? next.diffRenderSideBySide : defaults.diffRenderSideBySide;
	next.diffIgnoreTrimWhitespace =
		typeof next.diffIgnoreTrimWhitespace === 'boolean' ? next.diffIgnoreTrimWhitespace : defaults.diffIgnoreTrimWhitespace;
	next.diffShowMoves = typeof next.diffShowMoves === 'boolean' ? next.diffShowMoves : defaults.diffShowMoves;
	next.diffHideUnchangedRegions =
		typeof next.diffHideUnchangedRegions === 'boolean' ? next.diffHideUnchangedRegions : defaults.diffHideUnchangedRegions;
	next.breadcrumbsEnabled =
		typeof next.breadcrumbsEnabled === 'boolean' ? next.breadcrumbsEnabled : defaults.breadcrumbsEnabled;
	next.stickyScroll = typeof next.stickyScroll === 'boolean' ? next.stickyScroll : defaults.stickyScroll;

	return next;
}

/**
 * 加载编辑器设置并执行一次性迁移：
 * 修订号 1 时代 closeEmptyGroups 开关尚未接入关闭逻辑，持久化的 false 并非用户真实选择，迁移恢复为默认 true；
 * 迁移后数据携带当前修订号，此后用户手动关闭开关受尊重不再被迁移覆盖。
 */
export function migrateEditorSettingsOnLoad(loaded: Partial<EditorSettings> | null | undefined): EditorSettings {
	const next = normalizeEditorSettings(loaded);

	// info 仅修订号未升级且显式为 false 时纠正（true 与字段缺失均无需迁移）
	if ((loaded?.settingsRev ?? 1) < EDITOR_SETTINGS_REV && loaded?.closeEmptyGroups === false) {
		next.closeEmptyGroups = true;
	}
	next.settingsRev = EDITOR_SETTINGS_REV;

	return next;
}

/** 粘性滚动层数上限（与归一化边界一致） */
const STICKY_SCROLL_MAX_LINE_COUNT_LIMIT = 20;

/** 将 EditorSettings 映射为 Monaco IEditorOptions（readOnly 由调用方按场景传入：预览窗格只读，工作区文件可编辑） */
export function editorSettingsToMonacoOptions(s: EditorSettings, readOnly: boolean): Record<string, unknown> {
	return {
		readOnly,
		tabSize: s.tabSize,
		insertSpaces: s.insertSpaces,
		wordWrap: s.wordWrap,
		fontSize: s.fontSize,
		fontFamily: s.fontFamily,
		lineNumbers: s.lineNumbers,
		minimap: { enabled: s.minimap },
		'bracketPairColorization.enabled': s.bracketPairColorization,
		cursorStyle: s.cursorStyle,
		smoothScrolling: s.smoothScrolling,
		renderWhitespace: s.renderWhitespace,
		// info 粘性滚动关闭时不透传构造选项，避免覆盖 Monaco 默认语义
		...(s.stickyScroll
			? {
					stickyScroll: {
						enabled: true,
						maxLineCount: Math.min(
							Math.max(1, Math.floor(s.stickyScrollMaxLineCount)),
							STICKY_SCROLL_MAX_LINE_COUNT_LIMIT
						),
					},
				}
			: {}),
	};
}


type Props = {
	value: EditorSettings;
	onChange: (next: EditorSettings) => void;
};

export function EditorSettingsPanel({ value, onChange }: Props) {
	const { t } = useI18n();
	// info 渲染边界统一归一：脏枚举值会让下拉框无可选项而渲染空白
	const v = normalizeEditorSettings(value);

	// 文本域草稿（失焦落地，避免逐字符触发资源管理器重拉）
	const [filesExcludeDraft, setFilesExcludeDraft] = useState(() => formatGlobList(v.explorerFilesExcludePatterns));
	const [autoRevealExcludeDraft, setAutoRevealExcludeDraft] = useState(() =>
		formatGlobList(v.explorerAutoRevealExclude)
	);
	const [nestingPatternsDraft, setNestingPatternsDraft] = useState(() =>
		formatFileNestingPatterns(v.explorerFileNestingPatterns)
	);
	// 只读 glob 文本域草稿（失焦落地）
	const [readonlyIncludeDraft, setReadonlyIncludeDraft] = useState(() => formatGlobList(v.filesReadonlyInclude));
	const [readonlyExcludeDraft, setReadonlyExcludeDraft] = useState(() => formatGlobList(v.filesReadonlyExclude));
	// info 外部设置变化时同步草稿（失焦落地期间不会触发）
	useEffect(() => {
		setFilesExcludeDraft(formatGlobList(v.explorerFilesExcludePatterns));
	}, [v.explorerFilesExcludePatterns]);
	useEffect(() => {
		setAutoRevealExcludeDraft(formatGlobList(v.explorerAutoRevealExclude));
	}, [v.explorerAutoRevealExclude]);
	useEffect(() => {
		setNestingPatternsDraft(formatFileNestingPatterns(v.explorerFileNestingPatterns));
	}, [v.explorerFileNestingPatterns]);
	useEffect(() => {
		setReadonlyIncludeDraft(formatGlobList(v.filesReadonlyInclude));
	}, [v.filesReadonlyInclude]);
	useEffect(() => {
		setReadonlyExcludeDraft(formatGlobList(v.filesReadonlyExclude));
	}, [v.filesReadonlyExclude]);

	const patch = (p: Partial<EditorSettings>) => {
		onChange({ ...v, ...p });
	};

	return (
		<div className="ref-settings-panel ref-settings-panel--editor">
			<p className="ref-settings-lead">
				{t('editorSettings.lead')}
			</p>

			{/* ─── Text & Formatting（只读预览：隐藏 Tab/空格等编辑相关项）── */}
			<section className="ref-settings-agent-section" aria-labelledby="editor-text-h">
				<h2 id="editor-text-h" className="ref-settings-agent-section-title">{t('editorSettings.textFormatting')}</h2>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.wordWrap')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.wordWrap')}
						value={v.wordWrap}
						onChange={(s) => patch({ wordWrap: s as EditorSettings['wordWrap'] })}
						options={[
							{ value: 'off', label: t('editorSettings.optOff') },
							{ value: 'on', label: t('editorSettings.optOn') },
							{ value: 'wordWrapColumn', label: t('editorSettings.optWordWrapColumn') },
							{ value: 'bounded', label: t('editorSettings.optBounded') },
						]}
					/>
				</label>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.renderWhitespace')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.renderWhitespace')}
						value={v.renderWhitespace}
						onChange={(s) => patch({ renderWhitespace: s as EditorSettings['renderWhitespace'] })}
						options={[
							{ value: 'none', label: t('editorSettings.optNone') },
							{ value: 'boundary', label: t('editorSettings.optBoundary') },
							{ value: 'all', label: t('editorSettings.optAll') },
						]}
					/>
				</label>
			</section>

			{/* ─── Font ─── */}
			<section className="ref-settings-agent-section" aria-labelledby="editor-font-h">
				<h2 id="editor-font-h" className="ref-settings-agent-section-title">{t('editorSettings.font')}</h2>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.fontSize')}</span>
					<input
						type="number"
						min={8}
						max={32}
						value={v.fontSize}
						onChange={(e) => {
							const n = Number(e.target.value);
							if (n >= 8 && n <= 32) patch({ fontSize: n });
						}}
					/>
				</label>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.fontFamily')}</span>
					<input
						value={v.fontFamily}
						onChange={(e) => patch({ fontFamily: e.target.value })}
						placeholder="ui-monospace, Menlo, Consolas, monospace"
					/>
				</label>
			</section>

			{/* ─── Editor Groups（分组/标签行为） ─── */}
			<section className="ref-settings-agent-section" aria-labelledby="editor-groups-h">
				<h2 id="editor-groups-h" className="ref-settings-agent-section-title">{t('editorSettings.groups')}</h2>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.showTabs')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.showTabs')}
						value={v.showTabs}
						onChange={(s) => patch({ showTabs: s as EditorSettings['showTabs'] })}
						options={[
							{ value: 'multiple', label: 'multiple' },
							{ value: 'single', label: 'single' },
							{ value: 'none', label: 'none' },
						]}
					/>
				</label>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.tabSizing')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.tabSizing')}
						value={v.tabSizing}
						onChange={(s) => patch({ tabSizing: s as EditorSettings['tabSizing'] })}
						options={[
							{ value: 'fit', label: 'fit' },
							{ value: 'shrink', label: 'shrink' },
							{ value: 'fixed', label: 'fixed' },
						]}
					/>
				</label>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.splitDirection')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.splitDirection')}
						value={v.openSideBySideDirection}
						onChange={(s) => patch({ openSideBySideDirection: s as EditorSettings['openSideBySideDirection'] })}
						options={[
							{ value: 'right', label: 'right' },
							{ value: 'down', label: 'down' },
						]}
					/>
				</label>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.splitSizing')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.splitSizing')}
						value={v.splitSizing}
						onChange={(s) => patch({ splitSizing: s as EditorSettings['splitSizing'] })}
						options={[
							{ value: 'auto', label: 'auto' },
							{ value: 'distribute', label: 'distribute' },
							{ value: 'split', label: 'split' },
						]}
					/>
				</label>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.highlightModified')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.highlightModifiedDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.highlightModifiedTabs}
							className={`ref-settings-toggle ${v.highlightModifiedTabs ? 'is-on' : ''}`}
							onClick={() => patch({ highlightModifiedTabs: !v.highlightModifiedTabs })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.enablePreview')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.enablePreviewDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.enablePreview}
							className={`ref-settings-toggle ${v.enablePreview ? 'is-on' : ''}`}
							onClick={() => patch({ enablePreview: !v.enablePreview })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.restoreViewState')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.restoreViewStateDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.restoreViewState}
							className={`ref-settings-toggle ${v.restoreViewState ? 'is-on' : ''}`}
							onClick={() => patch({ restoreViewState: !v.restoreViewState })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.closeEmptyGroups')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.closeEmptyGroupsDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.closeEmptyGroups}
							className={`ref-settings-toggle ${v.closeEmptyGroups ? 'is-on' : ''}`}
							onClick={() => patch({ closeEmptyGroups: !v.closeEmptyGroups })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerAutoReveal')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerAutoRevealDesc')}</p>
						</div>
						<VoidSelect
							ariaLabel={t('editorSettings.explorerAutoReveal')}
							value={v.explorerAutoReveal}
							onChange={(s) => patch({ explorerAutoReveal: s as EditorSettings['explorerAutoReveal'] })}
							options={[
								{ value: 'off', label: t('editorSettings.optRevealOff') },
								{ value: 'on', label: t('editorSettings.optRevealOn') },
								{ value: 'focusNoScroll', label: t('editorSettings.optRevealNoScroll') },
							]}
						/>
					</div>
				</div>

				<div className="ref-settings-search-field">
					<label className="ref-settings-git-label" htmlFor="explorer-auto-reveal-exclude">
						{t('editorSettings.explorerAutoRevealExclude')}
					</label>
					<textarea
						id="explorer-auto-reveal-exclude"
						className="ref-settings-search-textarea"
						value={autoRevealExcludeDraft}
						rows={3}
						spellCheck={false}
						onChange={(e) => setAutoRevealExcludeDraft(e.target.value)}
						onBlur={() => patch({ explorerAutoRevealExclude: parseGlobList(autoRevealExcludeDraft) })}
					/>
					<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerAutoRevealExcludeDesc')}</p>
				</div>
			</section>

			{/* ─── Explorer ─── */}
			<section className="ref-settings-agent-section" aria-labelledby="editor-explorer-h">
				<h2 id="editor-explorer-h" className="ref-settings-agent-section-title">{t('editorSettings.explorerSection')}</h2>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.explorerOpenMode')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.explorerOpenMode')}
						value={v.explorerOpenMode}
						onChange={(s) => patch({ explorerOpenMode: s as EditorSettings['explorerOpenMode'] })}
						options={[
							{ value: 'singleClick', label: t('editorSettings.optSingleClick') },
							{ value: 'doubleClick', label: t('editorSettings.optDoubleClick') },
						]}
					/>
				</label>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.explorerExpandMode')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.explorerExpandMode')}
						value={v.explorerExpandMode}
						onChange={(s) => patch({ explorerExpandMode: s as EditorSettings['explorerExpandMode'] })}
						options={[
							{ value: 'singleClick', label: t('editorSettings.optSingleClick') },
							{ value: 'doubleClick', label: t('editorSettings.optDoubleClick') },
						]}
					/>
				</label>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.explorerFindMode')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.explorerFindMode')}
						value={v.explorerFindMode}
						onChange={(s) => patch({ explorerFindMode: s as EditorSettings['explorerFindMode'] })}
						options={[
							{ value: 'highlight', label: t('editorSettings.optFindHighlight') },
							{ value: 'filter', label: t('editorSettings.optFindFilter') },
						]}
					/>
				</label>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.explorerFindMatchType')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.explorerFindMatchType')}
						value={v.explorerFindMatchType}
						onChange={(s) => patch({ explorerFindMatchType: s as EditorSettings['explorerFindMatchType'] })}
						options={[
							{ value: 'fuzzy', label: t('editorSettings.optFindFuzzy') },
							{ value: 'contiguous', label: t('editorSettings.optFindContiguous') },
						]}
					/>
				</label>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.explorerIncrementalNaming')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.explorerIncrementalNaming')}
						value={v.explorerIncrementalNaming}
						onChange={(s) =>
							patch({ explorerIncrementalNaming: s as EditorSettings['explorerIncrementalNaming'] })
						}
						options={[
							{ value: 'simple', label: t('editorSettings.optNamingSimple') },
							{ value: 'smart', label: t('editorSettings.optNamingSmart') },
							{ value: 'disabled', label: t('editorSettings.optNamingDisabled') },
						]}
					/>
				</label>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerCompactFolders')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerCompactFoldersDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerCompactFolders}
							className={`ref-settings-toggle ${v.explorerCompactFolders ? 'is-on' : ''}`}
							onClick={() => patch({ explorerCompactFolders: !v.explorerCompactFolders })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerSortOrderReverse')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerSortOrderReverseDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerSortOrderReverse}
							className={`ref-settings-toggle ${v.explorerSortOrderReverse ? 'is-on' : ''}`}
							onClick={() => patch({ explorerSortOrderReverse: !v.explorerSortOrderReverse })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerConfirmDelete')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerConfirmDeleteDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerConfirmDelete}
							className={`ref-settings-toggle ${v.explorerConfirmDelete ? 'is-on' : ''}`}
							onClick={() => patch({ explorerConfirmDelete: !v.explorerConfirmDelete })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerConfirmDragAndDrop')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerConfirmDragAndDropDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerConfirmDragAndDrop}
							className={`ref-settings-toggle ${v.explorerConfirmDragAndDrop ? 'is-on' : ''}`}
							onClick={() => patch({ explorerConfirmDragAndDrop: !v.explorerConfirmDragAndDrop })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerEnableDragAndDrop')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerEnableDragAndDropDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerEnableDragAndDrop}
							className={`ref-settings-toggle ${v.explorerEnableDragAndDrop ? 'is-on' : ''}`}
							onClick={() => patch({ explorerEnableDragAndDrop: !v.explorerEnableDragAndDrop })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerFileNesting')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerFileNestingDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerFileNesting}
							className={`ref-settings-toggle ${v.explorerFileNesting ? 'is-on' : ''}`}
							onClick={() => patch({ explorerFileNesting: !v.explorerFileNesting })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerFileNestingExpand')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerFileNestingExpandDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerFileNestingExpand}
							className={`ref-settings-toggle ${v.explorerFileNestingExpand ? 'is-on' : ''}`}
							onClick={() => patch({ explorerFileNestingExpand: !v.explorerFileNestingExpand })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerOpenEditorsVisible')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerOpenEditorsVisibleDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerOpenEditorsVisible}
							className={`ref-settings-toggle ${v.explorerOpenEditorsVisible ? 'is-on' : ''}`}
							onClick={() => patch({ explorerOpenEditorsVisible: !v.explorerOpenEditorsVisible })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.explorerOpenEditorsMinVisible')}</span>
					<input
						type="number"
						min={0}
						max={20}
						value={v.explorerOpenEditorsMinVisible}
						onChange={(e) => {
							const n = Number(e.target.value);
							if (Number.isFinite(n) && n >= 0 && n <= 20) patch({ explorerOpenEditorsMinVisible: n });
						}}
					/>
				</label>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerConfirmPasteNative')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerConfirmPasteNativeDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerConfirmPasteNative}
							className={`ref-settings-toggle ${v.explorerConfirmPasteNative ? 'is-on' : ''}`}
							onClick={() => patch({ explorerConfirmPasteNative: !v.explorerConfirmPasteNative })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerEnableUndo')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerEnableUndoDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerEnableUndo}
							className={`ref-settings-toggle ${v.explorerEnableUndo ? 'is-on' : ''}`}
							onClick={() => patch({ explorerEnableUndo: !v.explorerEnableUndo })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.explorerConfirmUndo')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.explorerConfirmUndo')}
						value={v.explorerConfirmUndo}
						onChange={(s) => patch({ explorerConfirmUndo: s as EditorSettings['explorerConfirmUndo'] })}
						options={[
							{ value: 'verbose', label: t('editorSettings.explorerConfirmUndoOptVerbose') },
							{ value: 'default', label: t('editorSettings.explorerConfirmUndoOptDefault') },
							{ value: 'light', label: t('editorSettings.explorerConfirmUndoOptLight') },
						]}
					/>
				</label>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerExpandSingleFolderWorkspaces')}</div>
							<p className="ref-settings-agent-card-desc">
								{t('editorSettings.explorerExpandSingleFolderWorkspacesDesc')}
							</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerExpandSingleFolderWorkspaces}
							className={`ref-settings-toggle ${v.explorerExpandSingleFolderWorkspaces ? 'is-on' : ''}`}
							onClick={() => patch({ explorerExpandSingleFolderWorkspaces: !v.explorerExpandSingleFolderWorkspaces })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerAutoOpenDroppedFile')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerAutoOpenDroppedFileDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerAutoOpenDroppedFile}
							className={`ref-settings-toggle ${v.explorerAutoOpenDroppedFile ? 'is-on' : ''}`}
							onClick={() => patch({ explorerAutoOpenDroppedFile: !v.explorerAutoOpenDroppedFile })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.explorerCopyPathSeparator')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.explorerCopyPathSeparator')}
						value={v.explorerCopyPathSeparator}
						onChange={(s) => patch({ explorerCopyPathSeparator: s as EditorSettings['explorerCopyPathSeparator'] })}
						options={[
							{ value: 'auto', label: t('editorSettings.explorerCopyPathSeparatorOptAuto') },
							{ value: '/', label: t('editorSettings.explorerCopyPathSeparatorOptForwardSlash') },
							{ value: '\\', label: t('editorSettings.explorerCopyPathSeparatorOptBackslash') },
						]}
					/>
				</label>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.explorerCopyRelativePathSeparator')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.explorerCopyRelativePathSeparator')}
						value={v.explorerCopyRelativePathSeparator}
						onChange={(s) =>
							patch({ explorerCopyRelativePathSeparator: s as EditorSettings['explorerCopyRelativePathSeparator'] })
						}
						options={[
							{ value: 'auto', label: t('editorSettings.explorerCopyRelativePathSeparatorOptAuto') },
							{ value: '/', label: t('editorSettings.explorerCopyRelativePathSeparatorOptForwardSlash') },
							{ value: '\\', label: t('editorSettings.explorerCopyRelativePathSeparatorOptBackslash') },
						]}
					/>
				</label>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.filesEnableTrash')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.filesEnableTrashDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.filesEnableTrash}
							className={`ref-settings-toggle ${v.filesEnableTrash ? 'is-on' : ''}`}
							onClick={() => patch({ filesEnableTrash: !v.filesEnableTrash })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.workbenchTreeIndent')}</span>
					<input
						type="number"
						min={4}
						max={40}
						value={v.workbenchTreeIndent}
						onChange={(e) => {
							const n = Number(e.target.value);
							if (Number.isFinite(n) && n >= 4 && n <= 40) patch({ workbenchTreeIndent: n });
						}}
					/>
				</label>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.workbenchTreeRenderIndentGuides')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.workbenchTreeRenderIndentGuides')}
						value={v.workbenchTreeRenderIndentGuides}
						onChange={(s) =>
							patch({
								workbenchTreeRenderIndentGuides: s as EditorSettings['workbenchTreeRenderIndentGuides'],
							})
						}
						options={[
							{ value: 'always', label: t('editorSettings.workbenchTreeRenderIndentGuidesOptAlways') },
							{ value: 'onHover', label: t('editorSettings.workbenchTreeRenderIndentGuidesOptOnHover') },
							{ value: 'none', label: t('editorSettings.workbenchTreeRenderIndentGuidesOptNone') },
						]}
					/>
				</label>

				<div className="ref-settings-search-field">
					<label className="ref-settings-git-label" htmlFor="files-readonly-include">
						{t('editorSettings.filesReadonlyInclude')}
					</label>
					<textarea
						id="files-readonly-include"
						className="ref-settings-search-textarea"
						value={readonlyIncludeDraft}
						rows={3}
						spellCheck={false}
						onChange={(e) => setReadonlyIncludeDraft(e.target.value)}
						onBlur={() => patch({ filesReadonlyInclude: parseGlobList(readonlyIncludeDraft) })}
					/>
					<p className="ref-settings-agent-card-desc">{t('editorSettings.filesReadonlyIncludeDesc')}</p>
				</div>

				<div className="ref-settings-search-field">
					<label className="ref-settings-git-label" htmlFor="files-readonly-exclude">
						{t('editorSettings.filesReadonlyExclude')}
					</label>
					<textarea
						id="files-readonly-exclude"
						className="ref-settings-search-textarea"
						value={readonlyExcludeDraft}
						rows={3}
						spellCheck={false}
						onChange={(e) => setReadonlyExcludeDraft(e.target.value)}
						onBlur={() => patch({ filesReadonlyExclude: parseGlobList(readonlyExcludeDraft) })}
					/>
					<p className="ref-settings-agent-card-desc">{t('editorSettings.filesReadonlyExcludeDesc')}</p>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerGitDecorationsColors')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerGitDecorationsColorsDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerGitDecorationsColors}
							className={`ref-settings-toggle ${v.explorerGitDecorationsColors ? 'is-on' : ''}`}
							onClick={() => patch({ explorerGitDecorationsColors: !v.explorerGitDecorationsColors })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerGitDecorationsBadges')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerGitDecorationsBadgesDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerGitDecorationsBadges}
							className={`ref-settings-toggle ${v.explorerGitDecorationsBadges ? 'is-on' : ''}`}
							onClick={() => patch({ explorerGitDecorationsBadges: !v.explorerGitDecorationsBadges })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.explorerExcludeGitIgnore')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerExcludeGitIgnoreDesc')}</p>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={v.explorerExcludeGitIgnore}
							className={`ref-settings-toggle ${v.explorerExcludeGitIgnore ? 'is-on' : ''}`}
							onClick={() => patch({ explorerExcludeGitIgnore: !v.explorerExcludeGitIgnore })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-search-field">
					<label className="ref-settings-git-label" htmlFor="explorer-files-exclude">
						{t('editorSettings.explorerFilesExclude')}
					</label>
					<textarea
						id="explorer-files-exclude"
						className="ref-settings-search-textarea"
						value={filesExcludeDraft}
						rows={4}
						spellCheck={false}
						placeholder={t('editorSettings.explorerFilesExcludePlaceholder')}
						onChange={(e) => setFilesExcludeDraft(e.target.value)}
						onBlur={() => patch({ explorerFilesExcludePatterns: parseGlobList(filesExcludeDraft) })}
					/>
					<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerFilesExcludeDesc')}</p>
				</div>

				<div className="ref-settings-search-field">
					<label className="ref-settings-git-label" htmlFor="explorer-nesting-patterns">
						{t('editorSettings.explorerFileNestingPatterns')}
					</label>
					<textarea
						id="explorer-nesting-patterns"
						className="ref-settings-search-textarea"
						value={nestingPatternsDraft}
						rows={5}
						spellCheck={false}
						onChange={(e) => setNestingPatternsDraft(e.target.value)}
						onBlur={() => patch({ explorerFileNestingPatterns: parseFileNestingPatterns(nestingPatternsDraft) })}
					/>
					<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerFileNestingPatternsDesc')}</p>
				</div>
			</section>
			<section className="ref-settings-agent-section" aria-labelledby="editor-display-h">
				<h2 id="editor-display-h" className="ref-settings-agent-section-title">{t('editorSettings.display')}</h2>

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('editorSettings.lineNumbers')}</span>
					<VoidSelect
						ariaLabel={t('editorSettings.lineNumbers')}
						value={v.lineNumbers}
						onChange={(s) => patch({ lineNumbers: s as EditorSettings['lineNumbers'] })}
						options={[
							{ value: 'on', label: t('editorSettings.optOn') },
							{ value: 'off', label: t('editorSettings.optOff') },
							{ value: 'relative', label: t('editorSettings.optRelative') },
						]}
					/>
				</label>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.minimap')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.minimapDesc')}</p>
						</div>
						<button
							type="button"
							className={`ref-settings-toggle ${v.minimap ? 'is-on' : ''}`}
							role="switch"
							aria-checked={v.minimap}
							onClick={() => patch({ minimap: !v.minimap })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.bracketColorization')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.bracketColorizationDesc')}</p>
						</div>
						<button
							type="button"
							className={`ref-settings-toggle ${v.bracketPairColorization ? 'is-on' : ''}`}
							role="switch"
							aria-checked={v.bracketPairColorization}
							onClick={() => patch({ bracketPairColorization: !v.bracketPairColorization })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.smoothScrolling')}</div>
						</div>
						<button
							type="button"
							className={`ref-settings-toggle ${v.smoothScrolling ? 'is-on' : ''}`}
							role="switch"
							aria-checked={v.smoothScrolling}
							onClick={() => patch({ smoothScrolling: !v.smoothScrolling })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.blame')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.blameDesc')}</p>
						</div>
						<button
							type="button"
							className={`ref-settings-toggle ${v.blameEnabled ? 'is-on' : ''}`}
							role="switch"
							aria-checked={v.blameEnabled}
							onClick={() => patch({ blameEnabled: !v.blameEnabled })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>

				<div className="ref-settings-agent-card">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('editorSettings.stickyScroll')}</div>
							<p className="ref-settings-agent-card-desc">{t('editorSettings.stickyScrollDesc')}</p>
						</div>
						<div className="ref-settings-agent-card-controls">
							<label className="ref-settings-field ref-settings-field--compact ref-settings-field--inline">
								<span className="ref-visually-hidden">{t('editorSettings.stickyScrollMaxLineCount')}</span>
								<input
									type="number"
									min={1}
									max={20}
									aria-label={t('editorSettings.stickyScrollMaxLineCount')}
									value={v.stickyScrollMaxLineCount}
									onChange={(e) => {
										const n = Number(e.target.value);
										if (Number.isFinite(n) && n >= 1 && n <= 20) patch({ stickyScrollMaxLineCount: n });
									}}
								/>
							</label>
							<button
								type="button"
								className={`ref-settings-toggle ${v.stickyScroll ? 'is-on' : ''}`}
								role="switch"
								aria-checked={v.stickyScroll}
								onClick={() => patch({ stickyScroll: !v.stickyScroll })}
							>
								<span className="ref-settings-toggle-knob" />
							</button>
						</div>
					</div>
				</div>
			</section>

		</div>
	);
}
