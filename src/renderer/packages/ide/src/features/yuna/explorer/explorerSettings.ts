/**
 * explorerSettings — 资源管理器视图设置（explorer.* 配置项）：
 * 类型与默认值独立于编辑器设置面板，供树组件按需消费。
 * 规整与文本解析实现位于 explorerSettingsNormalize，本文件保持对外导出不变。
 */

import { DEFAULT_AUTO_REVEAL_EXCLUDE } from '../../../../../../../shared/ide/explorerGlob';
import type { IncrementalNamingMode } from '../../../../../../../shared/ide/incrementalNaming';

/** 单击/双击语义（workbench.list.openMode / workbench.tree.expandMode） */
export type ExplorerClickMode = 'singleClick' | 'doubleClick';

/** 树查找模式（workbench.list.defaultFindMode） */
export type ExplorerFindMode = 'highlight' | 'filter';

/** 匹配类型（workbench.list.defaultFindMatchType） */
export type ExplorerFindMatchType = 'fuzzy' | 'contiguous';

/** 自动定位模式（explorer.autoReveal） */
export type ExplorerAutoRevealMode = 'off' | 'on' | 'focusNoScroll';

/** 撤销确认级别（explorer.confirmUndo） */
export type ExplorerConfirmUndo = 'verbose' | 'default' | 'light';

/** 复制路径分隔符（explorer.copyPathSeparator / explorer.copyRelativePathSeparator） */
export type ExplorerPathSeparator = 'auto' | '/' | '\\';

/** 缩进参考线模式（workbench.tree.renderIndentGuides） */
export type ExplorerIndentGuidesMode = 'always' | 'onHover' | 'none';

/** Open Editors 最小可见行数范围（0 表示不限制） */
export const OPEN_EDITORS_MIN_VISIBLE_RANGE = { min: 0, max: 20 } as const;

/** 树缩进像素范围 */
export const TREE_INDENT_RANGE = { min: 4, max: 40 } as const;

/** 资源管理器视图设置 */
export type ExplorerViewSettings = {
	/** 自动定位活动文件（explorer.autoReveal） */
	autoReveal: ExplorerAutoRevealMode;
	/** 自动定位排除（explorer.autoRevealExclude） */
	autoRevealExclude: string[];
	/** 自定义隐藏项（files.exclude） */
	filesExcludePatterns: string[];
	/** 压缩单链目录（explorer.compactFolders） */
	compactFolders: boolean;
	/** 单击/双击打开文件（workbench.list.openMode） */
	openMode: ExplorerClickMode;
	/** 单击/双击展开目录（workbench.tree.expandMode） */
	expandMode: ExplorerClickMode;
	/** 排序方向反转（explorer.sortOrderReverse） */
	sortOrderReverse: boolean;
	/** 删除确认（explorer.confirmDelete） */
	confirmDelete: boolean;
	/** 拖拽移动/复制确认（explorer.confirmDragAndDrop） */
	confirmDragAndDrop: boolean;
	/** 启用拖拽（explorer.enableDragAndDrop） */
	enableDragAndDrop: boolean;
	/** 文件嵌套（explorer.fileNesting.enabled） */
	fileNesting: boolean;
	/** 文件嵌套默认展开（explorer.fileNesting.expand） */
	fileNestingExpand: boolean;
	/** 文件嵌套规则（explorer.fileNesting.patterns） */
	fileNestingPatterns: Record<string, string>;
	/** 编辑器列表分节可见（Open Editors） */
	openEditorsVisible: boolean;
	/** 已打开的编辑器最小可见行数（explorer.openEditors.minVisible；0 表示不限制） */
	openEditorsMinVisible: number;
	/** 粘贴系统剪贴板文件前确认（explorer.confirmPasteNative） */
	confirmPasteNative: boolean;
	/** 启用撤销/重做（explorer.enableUndo） */
	enableUndo: boolean;
	/** 撤销确认级别（explorer.confirmUndo） */
	confirmUndo: ExplorerConfirmUndo;
	/** 单文件夹工作区首次加载自动展开（explorer.expandSingleFolderWorkspaces） */
	expandSingleFolderWorkspaces: boolean;
	/** 拖入单个文件后自动打开（explorer.autoOpenDroppedFile） */
	autoOpenDroppedFile: boolean;
	/** 复制路径分隔符（explorer.copyPathSeparator） */
	copyPathSeparator: ExplorerPathSeparator;
	/** 复制相对路径分隔符（explorer.copyRelativePathSeparator） */
	copyRelativePathSeparator: ExplorerPathSeparator;
	/** 删除时使用回收站（files.enableTrash；关闭则永久删除） */
	filesEnableTrash: boolean;
	/** 只读 glob（files.readonlyInclude） */
	readonlyInclude: string[];
	/** 只读豁免 glob（files.readonlyExclude） */
	readonlyExclude: string[];
	/** 树缩进像素（workbench.tree.indent） */
	treeIndent: number;
	/** 缩进参考线模式（workbench.tree.renderIndentGuides） */
	renderIndentGuides: ExplorerIndentGuidesMode;
	/** git 装饰着色开关（explorer.decorations.colors；false 时文件/目录名不做 git 着色，徽标保留） */
	gitDecorationsColors: boolean;
	/** git 装饰徽标开关（explorer.decorations.badges；false 时隐藏字母徽标与气泡，着色保留） */
	gitDecorationsBadges: boolean;
	/** .gitignore 置灰开关（true=命中项置灰标记；false=不置灰也不过滤，且跳过主进程 check-ignore 查询） */
	excludeGitIgnore: boolean;
	/** 树查找模式 */
	findMode: ExplorerFindMode;
	/** 树查找匹配类型 */
	findMatchType: ExplorerFindMatchType;
	/** 重名增量命名策略（explorer.incrementalNaming） */
	incrementalNaming: IncrementalNamingMode;
};

/** 默认文件嵌套规则（与编辑器资源管理器默认值一致） */
export const DEFAULT_FILE_NESTING_PATTERNS: Record<string, string> = {
	'*.ts': '${capture}.js',
	'*.js': '${capture}.js.map, ${capture}.min.js, ${capture}.d.ts',
	'*.jsx': '${capture}.js',
	'*.tsx': '${capture}.ts',
	'tsconfig.json': 'tsconfig.*.json',
	'package.json': 'package-lock.json, yarn.lock, pnpm-lock.yaml, bun.lockb, bun.lock',
};

/** 默认资源管理器视图设置 */
export const DEFAULT_EXPLORER_VIEW_SETTINGS: ExplorerViewSettings = {
	autoReveal: 'on',
	autoRevealExclude: [...DEFAULT_AUTO_REVEAL_EXCLUDE],
	filesExcludePatterns: [],
	compactFolders: true,
	openMode: 'singleClick',
	expandMode: 'singleClick',
	sortOrderReverse: false,
	confirmDelete: true,
	confirmDragAndDrop: true,
	enableDragAndDrop: true,
	fileNesting: false,
	fileNestingExpand: true,
	fileNestingPatterns: DEFAULT_FILE_NESTING_PATTERNS,
	openEditorsVisible: true,
	openEditorsMinVisible: 0,
	confirmPasteNative: true,
	enableUndo: true,
	confirmUndo: 'default',
	expandSingleFolderWorkspaces: true,
	autoOpenDroppedFile: true,
	copyPathSeparator: 'auto',
	copyRelativePathSeparator: 'auto',
	filesEnableTrash: true,
	readonlyInclude: [],
	readonlyExclude: [],
	treeIndent: 8,
	renderIndentGuides: 'onHover',
	gitDecorationsColors: true,
	gitDecorationsBadges: true,
	excludeGitIgnore: true,
	findMode: 'highlight',
	findMatchType: 'fuzzy',
	incrementalNaming: 'simple',
};

export {
	normalizeExplorerViewSettings,
	explorerViewSettingsFromEditorSettings,
	formatFileNestingPatterns,
	parseFileNestingPatterns,
	type ExplorerEditorSettingsSource,
} from './explorerSettingsNormalize';
