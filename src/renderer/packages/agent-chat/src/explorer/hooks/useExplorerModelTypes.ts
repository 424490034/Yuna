/**
 * useExplorerModelTypes — 资源管理器数据编排 hook 的参数与产出契约（拆分模块共用，纯类型无运行时依赖）。
 */

import type { ExplorerRow } from '../flattenRows';
import type { ExplorerSelectionState } from '../behaviorTable';
import type { ExplorerSortOrder } from '../explorerSort';
import type { useExplorerInlineEdit } from '../useExplorerInlineEdit';

/** hook 参数（shell 可缺省：IDE 窗口初始化早期 yunaShell 尚未注入） */
export type UseExplorerModelParams = {
	/** 渲染进程 shell API（fs:listDir 逐参展开调用） */
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 根清单（主树=当前 workspace 单根；参考树=参考项目单根；模型天然支持多根） */
	roots: { rootKey: string; label: string; exists: boolean }[];
	/** 工作区持久化标识（展开态按此隔离；缺省按路径形态根键推导，无法推导时不持久化） */
	persistKey?: string;
	/** 外部刷新信号（useWorkspaceFileWatcher 防抖后的自增 epoch；变化时重拉已加载目录 diff 合并） */
	fsEpoch: number;
	/**
	 * 定向刷新信号（文件监听 paths 精确刷新）：非 null 时仅重拉 targets 内的已加载目录，
	 * 与全量 fsEpoch 通道并存；消费后由 onDirRefreshConsumed 置空。
	 */
	dirRefresh?: { targets: readonly { rootKey: string; rel: string }[] } | null;
	/** 定向刷新消费完成通知（explorer 侧消费即回调，调用方置空信号避免重复重拉） */
	onDirRefreshConsumed?: () => void;
	/** 编辑器激活文件 reveal（编辑器语义：传入时逐级加载定位并选中） */
	revealTarget: { rootKey: string; rel: string } | null;
	/** 自动定位排除规则（explorer.autoRevealExclude；缺省用默认值） */
	autoRevealExclude?: readonly string[];
	/** 新建提交回调（动作桥注入；缺省拒绝提交保持编辑态。rootKey=目标根键，多根树必传） */
	onCommitNew?: (rootKey: string, parentRel: string, name: string, kind: 'file' | 'dir') => Promise<boolean>;
	/** 重命名提交回调（动作桥注入；缺省拒绝提交保持编辑态。rootKey=条目所属根键） */
	onCommitRename?: (rootKey: string, rel: string, isDir: boolean, nextName: string) => Promise<boolean>;
	/** 同级排序模式（持久化偏好注入；缺省 default=文件夹在前按名） */
	sortOrder?: ExplorerSortOrder;
	/** 同级排序反转（explorer.sortOrderReverse） */
	sortReverse?: boolean;
	/** 压缩单链目录（explorer.compactFolders） */
	compactFolders?: boolean;
	/** 文件嵌套配置（explorer.fileNesting） */
	fileNesting?: { enabled: boolean; expand: boolean; patterns: Record<string, string> };
	/** 自定义隐藏 glob（files.exclude） */
	filesExcludePatterns?: string[];
	/** .gitignore 置灰标记开关（true=fs:listDir 请求 ignored 标记；false=跳过主进程 check-ignore 查询） */
	markGitIgnored?: boolean;
	/** 打开文件相对路径（按根；files.exclude 豁免用） */
	visibleRelsByRoot?: Record<string, string[]>;
	/** 过滤生效时平铺：为 true 时不套用文件嵌套 */
	bypassNesting?: boolean;
	/** 单根工作区首次加载自动展开（explorer.expandSingleFolderWorkspaces；多根沿用原行为） */
	expandSingleFolderWorkspaces?: boolean;
	/** 单根树失联降级标记（旧形态；为 true 时归属根计入根失联集合） */
	folderMissing?: boolean;
	/** 单根树根键（folderMissing 时的归属根；缺省取首个根） */
	rootKey?: string;
	/** 目录加载失败回调（非根目录；根目录失败由 rootErrorKeys 表达） */
	onLoadFailed?: (info: { rootKey: string; rel: string; isRoot: boolean }) => void;
};

/** hook 产出（ExplorerTree 消费契约） */
export type UseExplorerModelResult = {
	/** 可见行（展开态 + default 排序扁平化结果） */
	rows: ExplorerRow[];
	/** 展开集合（键 rootKey:rel） */
	expanded: ReadonlySet<string>;
	/** 切换目录展开/折叠（展开未加载目录触发懒加载） */
	toggleDir: (rootKey: string, rel: string) => void;
	/** 折叠全部 */
	collapseAll: () => void;
	/** 选择状态（焦点/选中集/anchor 分离） */
	selection: ExplorerSelectionState;
	/** 写入选择状态 */
	setSelection: (s: ExplorerSelectionState) => void;
	/** 手动刷新（B10.2：重拉全部已加载目录） */
	refresh: () => void;
	/** 确保目录已加载（reveal 逐级定位用） */
	ensureDirLoaded: (rootKey: string, rel: string) => Promise<void>;
	/** 展开目录（幂等：已展开不变；未加载触发懒加载）——新建时定位目标目录用 */
	expandDir: (rootKey: string, rel: string) => void;
	/** 切换任意展开键（文件嵌套行折叠用） */
	toggleExpandedKey: (key: string) => void;
	/** 内联编辑状态机（新建/重命名共用） */
	inlineEdit: ReturnType<typeof useExplorerInlineEdit>;
	/** 截断目录的实际条目总数 */
	truncatedTotal: (rootKey: string, rel: string) => number;
	/** 根目录加载失败集合（根行渲染错误标记用） */
	rootErrorKeys: ReadonlySet<string>;
	/** 根失联集合（exists=false / folderMissing；与 rootErrorKeys 同口径于模型根状态表） */
	missingRootKeys: ReadonlySet<string>;
	/** 目录子项名集合（外部拖入同名冲突预判用；未加载返回空集） */
	childNamesOf: (rootKey: string, rel: string) => ReadonlySet<string>;
};
