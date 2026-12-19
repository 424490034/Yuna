import type { RefObject } from 'react';
import type { SettingsNavId } from '../settings/SettingsPage';
import type { OpenEditorsGroup } from '../../explorer/openEditorsCore';
import type { OpenEditorsExternalDropPayload } from '../../explorer/openEditorsDrag';
import type { ExplorerRevealTarget } from '../../explorer/explorerRevealTarget';
import type { EditorSettings } from '../editor/EditorSettingsPanel';
import type {
	WorkspaceExplorerActions,
	WorkspaceExplorerHandle,
	ExplorerClipboardState,
	ExplorerFindScope,
} from '../../explorer/types';
import type { WorkspaceExplorerActionDeps } from '../../hooks/useWorkspaceExplorerActions';
import type { EditorTab } from '../editor/EditorTabBar';
import type { YunaFolder } from '../../utils/workspaceFolders';

/** shell 句柄（非空别名） */
type Shell = NonNullable<Window['yunaShell']>;

/** Git 面板 props（editor 左栏与 agent 右栏共用同一份数据/回调桥） */
export type EditorGitPaneProps = {
	/** 多根 folder 列表（主项目 + 参考项目；参考项目用于 SCM 分组） */
	shell: Shell | undefined;
	folders: YunaFolder[];
	hasShellAndWorkspace: boolean;
	onExplorerOpenFile: (rel: string) => void;
	onExplorerReferenceOpenFile: (rel: string, rootKey: string) => void;
	setWorkspacePickerOpen: (v: boolean) => void;
	/** 参考组 git 写操作失败提示（沿用 composer 错误 toast 通道） */
	onGitActionError: (msg: string) => void;
	/** 提交画布操作成功提示（复制提交 ID/消息等轻反馈，绿色 toast） */
	onGitActionInfo: (msg: string) => void;
	/** 打开 HEAD diff（Monaco DiffEditor；AppMainWorkspace 经 showFile 通道实现） */
	onOpenScmDiff: (rel: string) => void;
	/** 参考组打开 HEAD diff（rootKey 透传多根 showFile 通道） */
	onOpenScmReferenceDiff: (rel: string, rootKey: string) => void;
	/** 打开合并编辑器（冲突文件三栏解决；rootKey 缺省主项目） */
	onOpenScmMergeEditor: (rel: string, rootKey?: string) => void;
	/** 提交画布点击变更文件：编辑器 tab 打开 hash^ ↔ hash 内联 diff */
	onOpenCommitFile: (rel: string, hash: string, rootKey: string) => void;
	/** 打开文件 HEAD 版本（只读虚拟文档；rootKey 缺省主项目） */
	onOpenScmFileHead: (rel: string, rootKey?: string) => void;
	/** 打开提交级多文件差异（Graph 打开更改时） */
	onOpenScmCommitDiff?: (hash: string, rootKey: string) => void;
	/** 打开聚合多文件差异视图（编辑器区浮层；rootKey 透传多根） */
	onOpenScmMultiDiff: (rels: readonly string[], rootKey: string) => void;
	/** 当前活动编辑器相对路径（自动定位变更行） */
	activeRel: string;
	/** 当前活动编辑器所属 rootKey（自动定位时区分仓库） */
	activeRootKey: string;
};

/** 编辑器左栏对外 props（视图切换骨架 + 分区数据/回调桥） */
export interface EditorLeftSidebarProps {
	shell: Shell | undefined;
	workspace: string | null;
	ipcOk: string;
	editorLeftSidebarView: 'explorer' | 'search' | 'git' | 'extensions' | 'problems';
	setEditorLeftSidebarView: (v: 'explorer' | 'search' | 'git' | 'extensions' | 'problems') => void;
	editorExplorerCollapsed: boolean;
	toggleEditorExplorerCollapsed: () => void;
	/** 编辑器激活文件的联动定位目标（autoReveal 开 + 命中已知可达根才有值；null 表示不联动） */
	editorSidebarRevealTarget: ExplorerRevealTarget | null;
	editorExplorerScrollRef: RefObject<HTMLDivElement | null>;
	workspaceExplorerActions: WorkspaceExplorerActions | null;
	/** 参考树动作集工厂依赖（参考项渲染处按 rootKey 调纯工厂，操作项与主树一致） */
	referenceActionDeps: WorkspaceExplorerActionDeps;
	/** 资源管理器剪贴板状态（主树与参考树共享） */
	explorerClipboard: ExplorerClipboardState;
	setExplorerClipboard: (c: ExplorerClipboardState) => void;
	/** Find in Folder 范围（null=全工作区） */
	explorerFindScope: ExplorerFindScope;
	setExplorerFindScope: (s: ExplorerFindScope) => void;
	/** 搜索视图 seed 查询（quickOpen % 模式注入） */
	searchSeedQuery: string;
	/** seed 已消费（父层清空 draft） */
	onSearchSeedConsumed: () => void;
	/** openTabs（搜索面板替换跳过判定） */
	openTabs: EditorTab[];
	/** 激活编辑器缓冲替换（AppMainWorkspace 实现） */
	replaceInActiveBuffer: (rootKey: string, rel: string, fn: (text: string) => { text: string; count: number }) => Promise<{ handled: boolean; count: number }>;
	/** 打开匹配行（tab 携带 rootKey 与 revealLine；selection 提供时按匹配区间选中） */
	onOpenMatchAtLine: (
		rel: string,
		rootKey: string,
		line: number,
		selection?: { startColumn: number; endColumn: number },
	) => void;
	/** 全文替换成功后收尾（git/SCM 联动刷新） */
	onAfterContentReplace: () => void;
	/** 搜索结果多光标：把某文件内全部命中放到编辑器光标处 */
	onAddCursorsAtMatches: (rel: string, rootKey: string, matches: Array<{ line: number; startColumn: number; endColumn: number }>) => void;
	/** 轻提示通道（替换计数/跳过提示） */
	notifySearch: (msg: string) => void;
	/** 多根展示名（rootKey → basename） */
	rootNameOf: (rootKey: string) => string;
	fileMenuNewFile: () => void;
	revealWorkspaceInOs: (path: string) => void;
	onExplorerOpenFile: (rel: string) => void;
	setWorkspacePickerOpen: (v: boolean) => void;
	openSettingsPage: (nav: SettingsNavId) => void;
	/** 多根 folder 列表（主项目 + 参考项目） */
	folders: YunaFolder[];
	/** 参考项目增删请求进行中（按钮 loading） */
	referenceActionBusy: boolean;
	/** 添加参考项目（toast 由父层统一反馈），返回成功与否 */
	onAddReferenceFolder: (absPath: string) => Promise<boolean>;
	/** 移除参考项目（toast 由父层统一反馈） */
	onRemoveReferenceFolder: (rootKey: string) => Promise<boolean>;
	/** 参考项目重排（多根资源管理器根行拖拽） */
	onReorderReferenceFolders: (orderedRootKeys: string[]) => Promise<unknown>;
	/** 打开参考项目内文件（编辑器 tab 携带 rootKey；opts.pinned 双击转正固定打开） */
	onExplorerReferenceOpenFile: (rel: string, rootKey: string, opts?: { pinned?: boolean }) => void;
	/** 参考项目只读 git 徽标（rootKey → pathStatus；仅驱动树行徽标） */
	referencePathStatus: Record<string, Record<string, { xy: string; label: string }>>;
	/** 参考项目徽标状态刷新（添加/折叠展开时调用） */
	onRefreshReferenceStatus: (rootKey: string) => void;
	/** Git 面板桥接 props（AppMainWorkspace 统一组装，editor/agent 两布局共用同一份） */
	gitPaneProps: EditorGitPaneProps;
	/** 编辑器设置（资源管理器视图配置来源） */
	editorSettings?: EditorSettings;
	/** 当前活动标签 id（Open Editors 高亮） */
	activeTabId: string | null;
	/** 激活已打开编辑器（Open Editors 行点击） */
	onActivateOpenEditor: (tabId: string) => void;
	/** 关闭已打开编辑器（Open Editors 行关闭按钮） */
	onCloseOpenEditor: (tabId: string) => void;
	/** 关闭全部已打开编辑器（逐个走既有关闭链） */
	onCloseAllOpenEditors: (tabIds: readonly string[]) => void;
	/** 保存全部已打开编辑器（仅待保存集合批量落盘） */
	onSaveAllOpenEditors: (tabs: readonly EditorTab[]) => Promise<void> | void;
	/** 保存全部进行中（Open Editors 保存按钮 loading） */
	savingOpenEditors: boolean;
	/** 正在保存的 Open Editors 分组 id（组头保存按钮 loading） */
	savingGroupId?: string | null;
	/** 正在关闭的 Open Editors 分组 id（组头关闭按钮 loading） */
	closingGroupId?: string | null;
	/** Open Editors 行拖拽组内重排（来源 tab 落到目标 tab 前/后） */
	onReorderOpenEditors: (fromTabId: string, toTabId: string, position: 'before' | 'after') => void;
	/** 编辑器分组数据（多组时 Open Editors 按组渲染组头） */
	openEditorGroups?: readonly OpenEditorsGroup[];
	/** 保存指定分组（组内待保存标签逐个落盘） */
	onSaveOpenEditorGroup: (groupId: string) => void;
	/** 关闭指定分组（组内标签逐个走关闭链） */
	onCloseOpenEditorGroup: (groupId: string) => void;
	/** 预览标签固定（清除预览态） */
	onUnpinOpenEditor: (tabId: string) => void;
	/** 外部文件拖入 Open Editors 分组 */
	onDropOpenEditorsExternal: (payload: OpenEditorsExternalDropPayload) => void;
	/** 新建未命名文件（文件菜单相同保存对话框通道） */
	onNewUntitledFile: () => void;
	/** 切换编辑器组布局（单组 ↔ 双列） */
	onToggleEditorGroupLayout: () => void;
	/** 资源管理器树命令句柄（标题按钮与命令面板共用） */
	explorerTreeRef: RefObject<WorkspaceExplorerHandle | null>;
	/** 删除确认「不再询问」写回 */
	onDontAskExplorerDelete: () => void;
	/** Enter 打开文件后聚焦编辑器 */
	focusEditor: () => void;
	/** 参考根是否可编辑（false 时参考根展示只读锁；undefined 未接线不置锁） */
	referenceRootsEditable?: boolean;
	/** 错误提示通道（粘贴部分失败汇总） */
	notifyError?: (msg: string) => void;
	/** 导入目标只读判定（系统剪贴板导入门禁；缺省按非只读处理） */
	isReadonlyRel?: (rootKey: string, rel: string) => boolean;
	/** 切换左侧栏整体显隐（官方 iconClickBehavior=toggle 语义；缺省降级为面板内折叠） */
	onToggleSidebarCollapsed?: () => void;
}
