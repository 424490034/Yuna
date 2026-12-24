/** useExplorerCommandsWiring — 资源管理器树句柄、命令面板注册与树策略回调接线 */

import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	type Dispatch,
	type MutableRefObject,
	type SetStateAction,
} from 'react';
import type { editor as MonacoEditorNS } from 'monaco-editor';
import type { TFunction } from '../../../../../agent-chat/src/i18n';
import type { EditorSettings } from '../../../../../agent-chat/src/components/editor/EditorSettingsPanel';
import type { EditorTab } from '../../../../../agent-chat/src/components/editor/EditorTabBar';
import type { EditorPartLayout } from '../../../../../agent-chat/src/components/editor/grid/applyLayout';
import type { ShellLayoutMode } from '../../../../../agent-chat/src/components/shell/shellLayoutStorage';
import type { EditorGroupsCoreApi } from '../../../../../agent-chat/src/hooks/useEditorGroups';
import type { WorkspaceExplorerActions, WorkspaceExplorerHandle } from '../../../../../agent-chat/src/explorer/types';
import {
	clearCompareSelection,
	useCompareSelection,
} from '../../../../../agent-chat/src/explorer/compareSelection';
import {
	resolveExplorerRevealTarget,
	type ExplorerRevealTarget,
} from '../../../../../agent-chat/src/explorer/explorerRevealTarget';
import { MAIN_ROOT_KEY, type YunaFolder } from '../../../../../agent-chat/src/utils/workspaceFolders';
import {
	setExplorerQuickCommands,
	type ExplorerCommandGateInput,
	type ExplorerQuickCommand,
} from '../components/common/explorerQuickCommands';
import {
	buildExplorerQuickCommands,
	resolveExplorerImportReadonly,
} from './explorerWiringCore';

/** 编辑器左侧栏视图类型 */
type EditorLeftSidebarView = 'explorer' | 'search' | 'git' | 'extensions' | 'problems';

/** 命令接线入参 */
export type UseExplorerCommandsWiringParams = {
	/** 当前工作区路径 */
	workspace: string | null;
	/** 已打开标签池 */
	openTabs: EditorTab[];
	/** 活动标签 id */
	activeTabId: string | null;
	/** 多根 folder 清单 */
	folders: YunaFolder[];
	/** 自动定位排除规则 */
	explorerAutoRevealExclude?: readonly string[];
	/** 文案函数 */
	t: TFunction;
	/** 按活动标签取动作集 */
	actionsForActiveTab: (tab: EditorTab | undefined) => WorkspaceExplorerActions | null;
	/** 刷新 Git 状态 */
	refreshGit: () => void | Promise<unknown>;
	/** 写入布局模式 */
	setLayoutMode: Dispatch<SetStateAction<ShellLayoutMode>>;
	/** 写入左栏可见性 */
	setLeftSidebarOpen: Dispatch<SetStateAction<boolean>>;
	/** 写入编辑器左栏视图 */
	setEditorLeftSidebarView: (v: EditorLeftSidebarView) => void;
	/** 写入强制定位请求 */
	setExplorerRevealRequest: Dispatch<SetStateAction<ExplorerRevealTarget | null>>;
	/** 编辑器分组 API */
	editorGroupsApi: EditorGroupsCoreApi;
	/** 各组编辑器实例 */
	groupMonacoEditorsRef: MutableRefObject<Map<string, MonacoEditorNS.IStandaloneCodeEditor>>;
	/** 全局编辑器引用 */
	monacoEditorRef: MutableRefObject<MonacoEditorNS.IStandaloneCodeEditor | null>;
	/** 编辑器设置 */
	editorSettings?: EditorSettings;
	/** 写入编辑器设置 */
	onChangeEditorSettings: (next: EditorSettings) => void;
	/** 参考根是否可编辑 */
	referencesEditable?: boolean;
};

/** 命令接线返回值 */
export type ExplorerCommandsWiringResult = {
	/** 资源管理器树命令句柄 */
	explorerTreeRef: MutableRefObject<WorkspaceExplorerHandle | null>;
	/** 命令面板资源管理器命令 */
	explorerQuickCommands: readonly ExplorerQuickCommand[];
	/** Enter 打开文件后聚焦编辑器 */
	focusEditor: () => void;
	/** 切换编辑器组布局 */
	onToggleEditorGroupLayout: () => void;
	/** 删除确认「不再询问」 */
	onDontAskExplorerDelete: () => void;
	/** 导入目标只读判定 */
	isReadonlyRel: (rootKey: string, rel: string) => boolean;
};

/** 资源管理器树句柄、命令注册与树策略回调接线 */
export function useExplorerCommandsWiring({
	workspace,
	openTabs,
	activeTabId,
	folders,
	explorerAutoRevealExclude,
	t,
	actionsForActiveTab,
	refreshGit,
	setLayoutMode,
	setLeftSidebarOpen,
	setEditorLeftSidebarView,
	setExplorerRevealRequest,
	editorGroupsApi,
	groupMonacoEditorsRef,
	monacoEditorRef,
	editorSettings,
	onChangeEditorSettings,
	referencesEditable,
}: UseExplorerCommandsWiringParams): ExplorerCommandsWiringResult {
	/** 资源管理器树命令句柄 */
	const explorerTreeRef = useRef<WorkspaceExplorerHandle>(null);
	/** 比较基线 */
	const compareSelection = useCompareSelection();

	/** Enter 打开文件后聚焦活动组编辑器 */
	const focusEditor = useCallback(() => {
		const editor =
			groupMonacoEditorsRef.current.get(editorGroupsApi.activeGroupId) ?? monacoEditorRef.current;
		editor?.focus();
	}, [editorGroupsApi, groupMonacoEditorsRef, monacoEditorRef]);

	/** 切换编辑器组布局（单组 ↔ 双列） */
	const onToggleEditorGroupLayout = useCallback(() => {
		const single: EditorPartLayout = { orientation: 'horizontal', groups: [{}] };
		const twoColumns: EditorPartLayout = { orientation: 'horizontal', groups: [{}, {}] };
		editorGroupsApi.applyGridLayout(editorGroupsApi.groups.length > 1 ? single : twoColumns);
	}, [editorGroupsApi]);

	/** 删除确认「不再询问」写回 */
	const onDontAskExplorerDelete = useCallback(() => {
		onChangeEditorSettings({ ...(editorSettings ?? ({} as EditorSettings)), explorerConfirmDelete: false });
	}, [onChangeEditorSettings, editorSettings]);

	/** 导入目标只读判定（参考根不可编辑 + 只读 glob） */
	const isReadonlyRel = useCallback(
		(rootKey: string, rel: string) =>
			resolveExplorerImportReadonly({
				rootKey,
				rel,
				referencesEditable,
				include: editorSettings?.filesReadonlyInclude,
				exclude: editorSettings?.filesReadonlyExclude,
			}),
		[referencesEditable, editorSettings?.filesReadonlyInclude, editorSettings?.filesReadonlyExclude],
	);

	/** 命令面板资源管理器命令（无工作区时为空清单） */
	const explorerQuickCommands = useMemo(() => {
		const activeTab = openTabs.find((tab) => tab.id === activeTabId);
		const activeRel = activeTab?.filePath?.trim().replace(/\\/g, '/') ?? '';
		const activeRootKey = activeTab?.rootKey ?? MAIN_ROOT_KEY;
		const activeActions = actionsForActiveTab(activeTab);
		/** 显示活动文件的定位目标（命令即显式请求，不受 autoReveal 开关限制） */
		const revealTarget = resolveExplorerRevealTarget({
			autoReveal: 'on',
			autoRevealExclude: explorerAutoRevealExclude,
			activeTab,
			folders,
		});
		/** 比较命令仅在存在同根异文件基线时可用 */
		const compareReady =
			compareSelection != null &&
			activeRel !== '' &&
			compareSelection.rootKey === activeRootKey &&
			compareSelection.relPath !== activeRel;
		/** 复制命令要求活动文件、动作集就绪且非虚拟内容 */
		const canCopy = activeRel !== '' && activeActions != null && activeTab?.virtualContent == null;
		/** 门控输入 */
		const gateInput: ExplorerCommandGateInput = {
			hasWorkspace: Boolean(workspace),
			activeFilePath: activeTab?.filePath ?? null,
			activeRootKey,
			hasActionSet: activeActions != null,
			activeIsVirtual: activeTab?.virtualContent != null,
			canRevealActiveFile: revealTarget != null,
			compareBaseline: compareSelection
				? { relPath: compareSelection.relPath, rootKey: compareSelection.rootKey }
				: null,
		};
		return buildExplorerQuickCommands(
			gateInput,
			{
				newFile: () => explorerTreeRef.current?.beginCreate('file'),
				newFolder: () => explorerTreeRef.current?.beginCreate('dir'),
				refresh: () => {
					void refreshGit();
					explorerTreeRef.current?.refresh();
				},
				collapseAll: () => explorerTreeRef.current?.collapseAll(),
				revealActiveFile: () => {
					if (!revealTarget) {
						return;
					}
					setLayoutMode('editor');
					setLeftSidebarOpen(true);
					setEditorLeftSidebarView('explorer');
					setExplorerRevealRequest(revealTarget);
				},
				copyActivePath: () => {
					if (canCopy) {
						void activeActions?.copyAbsolutePath(activeRel);
					}
				},
				copyActiveRelativePath: () => {
					if (canCopy) {
						void activeActions?.copyRelativePath(activeRel);
					}
				},
				compareWithSelected: () => {
					if (!compareReady || !compareSelection) {
						return;
					}
					void activeActions?.compareFiles(
						{ relPath: compareSelection.relPath, rootKey: compareSelection.rootKey },
						{ relPath: activeRel, rootKey: activeRootKey },
					);
					clearCompareSelection();
				},
			},
			t,
		);
	}, [
		workspace, openTabs, activeTabId, actionsForActiveTab, explorerAutoRevealExclude, folders,
		compareSelection, t, refreshGit, setLayoutMode, setLeftSidebarOpen, setEditorLeftSidebarView,
		setExplorerRevealRequest,
	]);

	/** 命令清单写入外部 store；语义未变时由 store 内部抑制通知，避免渲染期 setState 循环 */
	useEffect(() => {
		setExplorerQuickCommands(explorerQuickCommands);
	}, [explorerQuickCommands]);

	return useMemo(
		() => ({ explorerTreeRef, explorerQuickCommands, focusEditor, onToggleEditorGroupLayout, onDontAskExplorerDelete, isReadonlyRel }),
		[explorerQuickCommands, focusEditor, onToggleEditorGroupLayout, onDontAskExplorerDelete, isReadonlyRel],
	);
}
