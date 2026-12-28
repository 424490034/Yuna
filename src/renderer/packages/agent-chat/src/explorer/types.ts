/**
 * explorer/types — 资源管理器域共享类型（模型/视图/行为/菜单/动作桥共用，纯类型无运行时依赖）。
 */

import type { YunaFolder } from '../utils/workspaceFolders';
import type { ExplorerViewSettings } from './explorerSettings';
import type { ExplorerRow } from './flattenRows';

/** 树条目（fs:listDir 产出） */
export type DirEntry = {
	name: string;
	isDirectory: boolean;
	rel: string;
	/** 命中 .gitignore（仅标记，不隐藏；前端置灰） */
	ignored?: boolean;
	/** 修改时间（排序 modified 时由主进程附带） */
	mtimeMs?: number;
	/** 软链接条目（目录与文件均覆盖；主进程按链接目标判定 isDirectory） */
	symlink?: boolean;
};

/** 单目录列表数据（entries + 主进程 listDir 截断标记） */
export type DirListData = { entries: DirEntry[]; truncated: boolean; total: number };

/** 剪贴板条目（剪切/复制携带的文件项） */
export type ExplorerClipboardItem = { rel: string; isDir: boolean };

/** 粘贴结果（结构化返回：区分整体成败、已完成落点与未完成源路径） */
export type ExplorerPasteResult = {
	/** 是否全部条目均完成 */
	ok: boolean;
	/** 已完成移动的落点相对路径 */
	moved: string[];
	/** 已完成复制的落点相对路径 */
	copied: string[];
	/** 未完成（失败或未处理）的源相对路径 */
	failed: string[];
	/** 失败原因（主进程错误码或 name-conflict；全部成功时缺省） */
	errorCode?: string;
};

/** 仓外导入结果条目（name=落点名称，rel=落点相对路径，isDir=是否目录） */
export type ExplorerImportItem = { name: string; rel: string; isDir?: boolean };

/** 仓外导入选项（同名覆盖仅按 overwriteNames 白名单；onImported 回传落点明细） */
export type ExplorerImportOptions = {
	/** 允许覆盖的条目名白名单（仅确认弹窗展示过的冲突名，未列入者走增量命名/跳过） */
	overwriteNames?: string[];
	/** 落点明细回调（自动打开拖入文件用） */
	onImported?: (imported: ExplorerImportItem[]) => void;
};

/** 资源管理器剪贴板状态（主树与参考树共享；mode 决定粘贴语义） */
export type ExplorerClipboardState = {
	mode: 'copy' | 'cut';
	items: ExplorerClipboardItem[];
	rootKey: string;
} | null;

/** 单行 git 状态色（由 label 映射类名） */
export type GitPathStatusMap = Record<string, { xy: string; label: string }>;

/** 右键菜单对应的主进程 / 应用层能力（主树与参考树动作集完全一致） */
export type WorkspaceExplorerActions = {
	openToSide: (rel: string) => void;
	openInBrowser: (rel: string) => void;
	/** 系统默认程序打开（主进程 shell.openPath 语义，交给操作系统关联程序） */
	openWithDefault: (rel: string) => void;
	revealInOs: (rel: string) => void;
	/** 传入作为 PTY 工作目录的相对路径（文件则为所在目录）；rootKey 由树实例透传 */
	openInTerminal: (cwdRel: string, rootKey?: string) => void;
	/** 在外部编辑器中打开（绝对路径直通主进程 openInExternalTool） */
	openInExternalEditor: (rel: string, rootKey?: string) => void | Promise<void>;
	/** 在目录内创建条目（支持 `a/b/c` 多级路径；kind=file 时尾段为文件名） */
	createEntry: (parentRel: string, name: string, kind: 'file' | 'dir') => Promise<boolean>;
	/** 添加文件/文件夹到对话（isDir=true 时目录段以 tag 形式展示）；label 为 chip 文案覆盖（根行传根显示名） */
	addToChat: (rel: string, isDir?: boolean, label?: string) => void;
	addToNewChat: (rel: string, isDir?: boolean, label?: string) => void;
	/** 粘贴剪贴板条目到目标目录（mode=copy 复制 / cut 移动；nameOverrides 承载重名增量命名结果） */
	pasteEntries: (
		destDirRel: string,
		mode: 'copy' | 'cut',
		items: ExplorerClipboardItem[],
		nameOverrides: Record<string, string>,
	) => Promise<ExplorerPasteResult>;
	/** 导入仓外（操作系统）文件/文件夹到目标目录：复制语义，重名自动增量命名；成功/部分成功返回 true */
	importEntries: (destDirRel: string, absPaths: string[], options?: ExplorerImportOptions) => Promise<boolean>;
	/** 仓内拖拽移动条目到目标目录：剪切粘贴语义（重名自动增量命名），成功返回 true */
	moveEntries: (destDirRel: string, items: ExplorerClipboardItem[]) => Promise<boolean>;
	copyAbsolutePath: (rel: string) => void;
	copyRelativePath: (rel: string) => void;
	/** 重命名条目：nextName 为已 trim 的新名称，成功返回 true（失败经错误提示反馈后可重试） */
	rename: (rel: string, isDirectory: boolean, nextName: string) => Promise<boolean>;
	/** 删除条目（移到回收站；多选批量），成功返回 true */
	trashEntries: (rels: string[]) => Promise<boolean>;
	/** 永久删除条目（不可恢复；多选批量），成功返回 true */
	deletePermanentEntries: (rels: string[]) => Promise<boolean>;
	/** 以 Monaco DiffEditor 打开两文件对比（A=左侧 original，B=右侧 modified；A/B 同根） */
	compareFiles: (a: { relPath: string; rootKey: string }, b: { relPath: string; rootKey: string }) => void | Promise<void>;
};

/** inline 输入状态机（新建文件/新建文件夹/重命名共用同一输入行；多根树携带目标根键） */
export type ExplorerInlineEdit =
	| { kind: 'new-file' | 'new-dir'; parentRel: string; rootKey: string }
	| { kind: 'rename'; rel: string; isDir: boolean; initial: string; rootKey: string }
	| null;

/** 资源管理器树实例对外暴露的命令（标题栏按钮经 ref 调用） */
export type WorkspaceExplorerHandle = {
	/** 以当前选中项为基准打开新建条目 inline 输入（kind 决定文件/文件夹；无选中=首个根） */
	beginCreate: (kind: 'file' | 'dir') => void;
	/** 折叠全部已展开目录 */
	collapseAll: () => void;
	/** 手动刷新：重拉全部已加载目录（B10.2） */
	refresh: () => void;
};

/** Find in Folder 范围（rootKey 定位根，dirRel 为目录相对路径） */
export type ExplorerFindScope = { rootKey: string; dirRel: string } | null;

/** ExplorerTree 组件 props（多根单树：主工作区 + 参考项目作为相邻顶级节点，VS Code 排列） */
export type ExplorerTreeProps = {
	/** 渲染进程 shell API（缺省时树渲染空态，IDE 窗口初始化早期 yunaShell 未注入） */
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 根清单（多根：首个=主项目，其后为参考项目；exists=false 的根渲染灰态且不发起 fs 请求） */
	roots: { rootKey: string; label: string; exists: boolean }[];
	/** 兜底 git 状态映射（pathStatusByRoot 未覆盖该根时使用；单根树直接传当前根状态） */
	pathStatus: GitPathStatusMap;
	/** 按根的 git 状态映射（多根合并树用；缺省回退 pathStatus） */
	pathStatusByRoot?: Record<string, GitPathStatusMap>;
	/** 编辑器激活文件定位（VS Code reveal 语义；空串不定位） */
	selectedRel: string;
	/** 定位目标归属根键（多根合并树按根定位到对应子树；缺省回落树焦点根） */
	selectedRootKey?: string;
	/** 外部 fs 刷新 epoch（沿用旧 treeEpoch 传参位） */
	fsEpoch: number;
	/** 定向刷新信号（文件监听 paths 精确刷新；null=无定向请求） */
	dirRefresh?: { targets: readonly { rootKey: string; rel: string }[] } | null;
	/** 定向刷新消费完成通知（explorer 消费即回调，调用方置空信号） */
	onDirRefreshConsumed?: () => void;
	/** 文件行打开回调（rootKey 由树透传：主根/参考根分别路由；opts.pinned=true 双击转正固定打开） */
	onOpenFile: (rel: string, rootKey?: string, opts?: { pinned?: boolean; preserveFocus?: boolean }) => void;
	/** 兜底动作集（actionsByRoot 未覆盖该根时使用；单根树直接传当前根动作集） */
	explorerActions: WorkspaceExplorerActions | null;
	/** 按根的动作集（多根合并树用：每根一组动作，缺省回退 explorerActions） */
	actionsByRoot?: Record<string, WorkspaceExplorerActions | null>;
	/** 参考项目根「移除参考项目」回调（提供时根行右键菜单出现该项） */
	onRemoveRoot?: (rootKey: string) => unknown;
	/** 共享剪贴板状态（多根互通；粘贴/剪切/复制仅同根启用） */
	clipboard: ExplorerClipboardState;
	setClipboard: (c: ExplorerClipboardState) => void;
	/** 取消剪切态（提供时 Esc 清空剪切优先调用；缺省回退 setClipboard(null)） */
	onCancelCut?: () => void;
	/** 目录行「在文件夹中查找」回调（rootKey 由树透传） */
	onFindInFolder: (dirRel: string, rootKey?: string) => void;
	/** 参考树传，主树省略（剪贴板归属/reveal 根判定；多根树省略） */
	rootKey?: string;
	/** 失联降级：整树灰态不发起 fs 请求（单根旧形态；多根树用 roots[].exists 表达） */
	folderMissing?: boolean;
	/** 资源管理器视图设置（explorer.* 配置；缺省用默认值） */
	settings?: Partial<ExplorerViewSettings>;
	/** autoReveal=focusNoScroll：定位选中但不滚动到视口 */
	revealFocusNoScroll?: boolean;
	/** 打开文件相对路径（按根；files.exclude 豁免用） */
	visibleRelsByRoot?: Record<string, string[]>;
	/** 根目录拖拽重排（多根工作区；主根不参与；可返回 Promise 以承载执行期 loading） */
	onReorderRoots?: (sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => void | Promise<unknown>;
	/** 可重排根键集合（参考根） */
	reorderableRootKeys?: readonly string[];
	/** 行相对路径 → 绝对路径（树拖出编辑器区开档用；上层按根映射提供，缺省不写 uri-list） */
	resolveAbsPath?: (rootKey: string, relPath: string) => string | null;
	/** 工作区持久化标识（显式键优先；缺省按路径形态的根键推导，无法推导则不持久化） */
	persistKey?: string;
	/** 只读根键集合（显式清单优先；未提供时按 referenceRootsEditable 推导） */
	readOnlyRootKeys?: readonly string[];
	/** 参考根是否可编辑（未接线 undefined 时不置锁；false 时全部参考根展示只读锁，主根永不置锁） */
	referenceRootsEditable?: boolean;
	/** 错误提示通道（粘贴部分失败时汇总未完成数量） */
	notifyError?: (msg: string) => void;
	/** 行级只读判定（缺省仅按只读根集合判定；上层可补充其他只读来源） */
	isReadonlyRow?: (row: ExplorerRow) => boolean;
	/** 根内相对路径只读判定（系统剪贴板导入目标门禁用；缺省按非只读处理） */
	isReadonlyRel?: (rootKey: string, rel: string) => boolean;
	/** 行级未保存修改判定（删除前置警告用；缺省跳过未保存检查） */
	isRowDirty?: (row: ExplorerRow) => boolean;
	/** 「不再询问」勾选后的写回回调（缺省不展示复选框；仅回收站删除确认使用） */
	onDontAskDelete?: () => void;
	/** Enter 打开文件后请求编辑器获得焦点（缺省不处理；Space 预览打开不调用） */
	focusEditor?: () => void;
};

/** 导出 folder 类型（树组件 props 用） */
export type { YunaFolder };
