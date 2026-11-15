/**
 * explorerSettingsNormalize —— 资源管理器视图设置的规整、编辑器设置映射与嵌套规则文本解析。
 * 类型与默认值仍由 explorerSettings 维护，本模块只承载转换逻辑。
 */

import { DEFAULT_AUTO_REVEAL_EXCLUDE } from '../../../../../../../shared/ide/explorerGlob';
import type { IncrementalNamingMode } from '../../../../../../../shared/ide/incrementalNaming';
import {
	DEFAULT_EXPLORER_VIEW_SETTINGS,
	DEFAULT_FILE_NESTING_PATTERNS,
	OPEN_EDITORS_MIN_VISIBLE_RANGE,
	TREE_INDENT_RANGE,
	type ExplorerAutoRevealMode,
	type ExplorerClickMode,
	type ExplorerConfirmUndo,
	type ExplorerFindMatchType,
	type ExplorerFindMode,
	type ExplorerIndentGuidesMode,
	type ExplorerPathSeparator,
	type ExplorerViewSettings,
} from './explorerSettings';

/** 布尔项规整（非布尔回落默认） */
function boolOr(value: unknown, fallback: boolean): boolean {
	return typeof value === 'boolean' ? value : fallback;
}

/** 字符串列表规整（非数组回落默认；丢弃非字符串与空串） */
function stringListOr(value: unknown, fallback: readonly string[]): string[] {
	if (!Array.isArray(value)) {
		return [...fallback];
	}
	return value.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
}

/** 自动定位模式规整（兼容历史布尔持久化） */
function autoRevealModeOf(value: unknown): ExplorerAutoRevealMode {
	if (value === true) {
		return 'on';
	}
	if (value === false) {
		return 'off';
	}
	return value === 'focusNoScroll' || value === 'on' || value === 'off' ? value : 'on';
}

/** 重名增量命名策略规整（非法取值回落 simple） */
function incrementalNamingModeOf(value: unknown): IncrementalNamingMode {
	return value === 'smart' || value === 'disabled' ? value : 'simple';
}

/** 枚举项规整（取值不在白名单内回落默认） */
function enumOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
	return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** 数字项规整：非有限数回落默认，其余取整并夹取到范围内 */
function clampedIntOr(value: unknown, fallback: number, range: { min: number; max: number }): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return fallback;
	}
	return Math.min(range.max, Math.max(range.min, Math.round(value)));
}

/** 撤销确认级别规整（非法取值回落 default） */
function confirmUndoOf(value: unknown): ExplorerConfirmUndo {
	return enumOf(value, ['verbose', 'default', 'light'] as const, 'default');
}

/** 路径分隔符规整（非法取值回落 auto） */
function pathSeparatorOf(value: unknown): ExplorerPathSeparator {
	return enumOf(value, ['auto', '/', '\\'] as const, 'auto');
}

/** 缩进参考线模式规整（非法取值回落 onHover） */
function indentGuidesOf(value: unknown): ExplorerIndentGuidesMode {
	return enumOf(value, ['always', 'onHover', 'none'] as const, 'onHover');
}

/**
 * 规整资源管理器视图设置：非法枚举/类型回落默认值。
 * @param partial 来源设置（可为空）。
 */
export function normalizeExplorerViewSettings(
	partial: Partial<ExplorerViewSettings> | null | undefined,
): ExplorerViewSettings {
	const src = partial ?? {};
	/** 嵌套规则：非对象回落默认，值统一转为字符串 */
	const patterns: Record<string, string> = {};
	const rawPatterns = src.fileNestingPatterns;
	if (rawPatterns && typeof rawPatterns === 'object') {
		for (const [key, value] of Object.entries(rawPatterns)) {
			if (key && typeof value === 'string') {
				patterns[key] = value;
			}
		}
	}
	return {
		autoReveal: autoRevealModeOf(src.autoReveal),
		autoRevealExclude: stringListOr(src.autoRevealExclude, DEFAULT_AUTO_REVEAL_EXCLUDE),
		filesExcludePatterns: stringListOr(src.filesExcludePatterns, []),
		compactFolders: boolOr(src.compactFolders, DEFAULT_EXPLORER_VIEW_SETTINGS.compactFolders),
		openMode: src.openMode === 'doubleClick' ? 'doubleClick' : 'singleClick',
		expandMode: src.expandMode === 'doubleClick' ? 'doubleClick' : 'singleClick',
		sortOrderReverse: boolOr(src.sortOrderReverse, DEFAULT_EXPLORER_VIEW_SETTINGS.sortOrderReverse),
		confirmDelete: boolOr(src.confirmDelete, DEFAULT_EXPLORER_VIEW_SETTINGS.confirmDelete),
		confirmDragAndDrop: boolOr(src.confirmDragAndDrop, DEFAULT_EXPLORER_VIEW_SETTINGS.confirmDragAndDrop),
		enableDragAndDrop: boolOr(src.enableDragAndDrop, DEFAULT_EXPLORER_VIEW_SETTINGS.enableDragAndDrop),
		fileNesting: boolOr(src.fileNesting, DEFAULT_EXPLORER_VIEW_SETTINGS.fileNesting),
		fileNestingExpand: boolOr(src.fileNestingExpand, DEFAULT_EXPLORER_VIEW_SETTINGS.fileNestingExpand),
		fileNestingPatterns: Object.keys(patterns).length > 0 ? patterns : DEFAULT_FILE_NESTING_PATTERNS,
		openEditorsVisible: boolOr(src.openEditorsVisible, DEFAULT_EXPLORER_VIEW_SETTINGS.openEditorsVisible),
		openEditorsMinVisible: clampedIntOr(
			src.openEditorsMinVisible,
			DEFAULT_EXPLORER_VIEW_SETTINGS.openEditorsMinVisible,
			OPEN_EDITORS_MIN_VISIBLE_RANGE
		),
		confirmPasteNative: boolOr(src.confirmPasteNative, DEFAULT_EXPLORER_VIEW_SETTINGS.confirmPasteNative),
		enableUndo: boolOr(src.enableUndo, DEFAULT_EXPLORER_VIEW_SETTINGS.enableUndo),
		confirmUndo: confirmUndoOf(src.confirmUndo),
		expandSingleFolderWorkspaces: boolOr(
			src.expandSingleFolderWorkspaces,
			DEFAULT_EXPLORER_VIEW_SETTINGS.expandSingleFolderWorkspaces
		),
		autoOpenDroppedFile: boolOr(src.autoOpenDroppedFile, DEFAULT_EXPLORER_VIEW_SETTINGS.autoOpenDroppedFile),
		copyPathSeparator: pathSeparatorOf(src.copyPathSeparator),
		copyRelativePathSeparator: pathSeparatorOf(src.copyRelativePathSeparator),
		filesEnableTrash: boolOr(src.filesEnableTrash, DEFAULT_EXPLORER_VIEW_SETTINGS.filesEnableTrash),
		readonlyInclude: stringListOr(src.readonlyInclude, []),
		readonlyExclude: stringListOr(src.readonlyExclude, []),
		treeIndent: clampedIntOr(src.treeIndent, DEFAULT_EXPLORER_VIEW_SETTINGS.treeIndent, TREE_INDENT_RANGE),
		renderIndentGuides: indentGuidesOf(src.renderIndentGuides),
		gitDecorationsColors: boolOr(src.gitDecorationsColors, DEFAULT_EXPLORER_VIEW_SETTINGS.gitDecorationsColors),
		gitDecorationsBadges: boolOr(src.gitDecorationsBadges, DEFAULT_EXPLORER_VIEW_SETTINGS.gitDecorationsBadges),
		excludeGitIgnore: boolOr(src.excludeGitIgnore, DEFAULT_EXPLORER_VIEW_SETTINGS.excludeGitIgnore),
		findMode: src.findMode === 'filter' ? 'filter' : 'highlight',
		findMatchType: src.findMatchType === 'contiguous' ? 'contiguous' : 'fuzzy',
		incrementalNaming: incrementalNamingModeOf(src.incrementalNaming),
	};
}

/** 编辑器设置中的资源管理器字段（结构兼容，避免跨模块类型循环依赖） */
export type ExplorerEditorSettingsSource = {
	explorerAutoReveal?: ExplorerAutoRevealMode | boolean;
	explorerAutoRevealExclude?: string[];
	explorerFilesExcludePatterns?: string[];
	explorerCompactFolders?: boolean;
	explorerOpenMode?: ExplorerClickMode;
	explorerExpandMode?: ExplorerClickMode;
	explorerSortOrderReverse?: boolean;
	explorerConfirmDelete?: boolean;
	explorerConfirmDragAndDrop?: boolean;
	explorerEnableDragAndDrop?: boolean;
	explorerFileNesting?: boolean;
	explorerFileNestingExpand?: boolean;
	explorerFileNestingPatterns?: Record<string, string>;
	explorerOpenEditorsVisible?: boolean;
	explorerOpenEditorsMinVisible?: number;
	explorerConfirmPasteNative?: boolean;
	explorerEnableUndo?: boolean;
	explorerConfirmUndo?: ExplorerConfirmUndo;
	explorerExpandSingleFolderWorkspaces?: boolean;
	explorerAutoOpenDroppedFile?: boolean;
	explorerCopyPathSeparator?: ExplorerPathSeparator;
	explorerCopyRelativePathSeparator?: ExplorerPathSeparator;
	filesEnableTrash?: boolean;
	filesReadonlyInclude?: string[];
	filesReadonlyExclude?: string[];
	workbenchTreeIndent?: number;
	workbenchTreeRenderIndentGuides?: ExplorerIndentGuidesMode;
	explorerGitDecorationsColors?: boolean;
	explorerGitDecorationsBadges?: boolean;
	explorerExcludeGitIgnore?: boolean;
	explorerFindMode?: ExplorerFindMode;
	explorerFindMatchType?: ExplorerFindMatchType;
	explorerIncrementalNaming?: IncrementalNamingMode;
};

/**
 * 从编辑器设置映射出资源管理器视图设置。
 * @param source 编辑器设置（缺省用默认值）。
 */
export function explorerViewSettingsFromEditorSettings(
	source: ExplorerEditorSettingsSource | null | undefined,
): ExplorerViewSettings {
	return normalizeExplorerViewSettings({
		autoReveal: autoRevealModeOf(source?.explorerAutoReveal),
		autoRevealExclude: source?.explorerAutoRevealExclude,
		filesExcludePatterns: source?.explorerFilesExcludePatterns,
		compactFolders: source?.explorerCompactFolders,
		openMode: source?.explorerOpenMode,
		expandMode: source?.explorerExpandMode,
		sortOrderReverse: source?.explorerSortOrderReverse,
		confirmDelete: source?.explorerConfirmDelete,
		confirmDragAndDrop: source?.explorerConfirmDragAndDrop,
		enableDragAndDrop: source?.explorerEnableDragAndDrop,
		fileNesting: source?.explorerFileNesting,
		fileNestingExpand: source?.explorerFileNestingExpand,
		fileNestingPatterns: source?.explorerFileNestingPatterns,
		openEditorsVisible: source?.explorerOpenEditorsVisible,
		openEditorsMinVisible: source?.explorerOpenEditorsMinVisible,
		confirmPasteNative: source?.explorerConfirmPasteNative,
		enableUndo: source?.explorerEnableUndo,
		confirmUndo: source?.explorerConfirmUndo,
		expandSingleFolderWorkspaces: source?.explorerExpandSingleFolderWorkspaces,
		autoOpenDroppedFile: source?.explorerAutoOpenDroppedFile,
		copyPathSeparator: source?.explorerCopyPathSeparator,
		copyRelativePathSeparator: source?.explorerCopyRelativePathSeparator,
		filesEnableTrash: source?.filesEnableTrash,
		readonlyInclude: source?.filesReadonlyInclude,
		readonlyExclude: source?.filesReadonlyExclude,
		treeIndent: source?.workbenchTreeIndent,
		renderIndentGuides: source?.workbenchTreeRenderIndentGuides,
		gitDecorationsColors: source?.explorerGitDecorationsColors,
		gitDecorationsBadges: source?.explorerGitDecorationsBadges,
		excludeGitIgnore: source?.explorerExcludeGitIgnore,
		findMode: source?.explorerFindMode,
		findMatchType: source?.explorerFindMatchType,
		incrementalNaming: source?.explorerIncrementalNaming,
	});
}

/**
 * 文件嵌套规则格式化为设置文本（每行 `父模式 = 子模式, 子模式`）。
 * @param patterns 嵌套规则。
 */
export function formatFileNestingPatterns(patterns: Record<string, string>): string {
	return Object.entries(patterns)
		.map(([parent, children]) => `${parent} = ${children}`)
		.join('\n');
}

/**
 * 解析设置文本为文件嵌套规则（忽略空行与注释；缺少 `=` 的行跳过）。
 * @param text 多行文本。
 */
export function parseFileNestingPatterns(text: string): Record<string, string> {
	const result: Record<string, string> = {};
	for (const line of text.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) {
			continue;
		}
		const eq = trimmed.indexOf('=');
		if (eq <= 0) {
			continue;
		}
		const parent = trimmed.slice(0, eq).trim();
		const children = trimmed.slice(eq + 1).trim();
		if (parent && children) {
			result[parent] = children;
		}
	}
	return result;
}
