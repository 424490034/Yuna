/** useEditorSidebarProps — 编辑器左侧栏 props 组装（explorer/search/git/extensions/problems 视图共用） */

import { useCallback, useMemo, type RefObject } from 'react';
import type { EditorGitPaneProps } from '../../../../../agent-chat/src/components/sidebar/EditorLeftSidebar';
import type { ShellLeftRailGroupProps } from '../components/shell/ShellWorkspaceColumns';
import type { EditorSettings } from '../../../../../agent-chat/src/components/editor/EditorSettingsPanel';
import type { EditorTab } from '../../../../../agent-chat/src/components/editor/EditorTabBar';
import type { SettingsNavId } from '../../../../../agent-chat/src/types/settingsNav';
import type { ExplorerClipboardState, ExplorerFindScope, WorkspaceExplorerActions, WorkspaceExplorerHandle } from '../../../../../agent-chat/src/explorer/types';
import type { ExplorerRevealTarget } from '../../../../../agent-chat/src/explorer/explorerRevealTarget';
import type { OpenEditorsExternalDropPayload } from '../../../../../agent-chat/src/explorer/openEditorsDrag';
import type { OpenEditorsGroup } from '../../../../../agent-chat/src/explorer/openEditorsCore';
import type { YunaFolder } from '../../../../../agent-chat/src/utils/workspaceFolders';
import type { WorkspaceExplorerActionDeps } from '../../../../../agent-chat/src/hooks/useWorkspaceExplorerActions';

/** 编辑器左侧栏 props 类型 */
type EditorSidebarProps = ShellLeftRailGroupProps['editorLeftSidebarProps'];

/** 编辑器左侧栏视图类型 */
type EditorLeftSidebarView = 'explorer' | 'search' | 'git' | 'extensions' | 'problems';

/** 侧栏 props 组装入参 */
export type UseEditorSidebarPropsParams = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	workspace: string | null;
	ipcOk: string;
	editorLeftSidebarView: EditorLeftSidebarView;
	setEditorLeftSidebarView: (v: EditorLeftSidebarView) => void;
	/** 活动栏点击当前激活图标切整体显隐（官方 toggleSidebarVisibility 语义） */
	onToggleSidebarCollapsed?: () => void;
	editorExplorerCollapsed: boolean;
	toggleEditorExplorerCollapsed: () => void;
	editorSidebarRevealTarget: ExplorerRevealTarget | null;
	editorExplorerScrollRef: RefObject<HTMLDivElement | null>;
	workspaceExplorerActions: WorkspaceExplorerActions | null;
	referenceActionDeps: WorkspaceExplorerActionDeps;
	explorerClipboard: ExplorerClipboardState;
	setExplorerClipboard: (c: ExplorerClipboardState) => void;
	explorerFindScope: ExplorerFindScope;
	setExplorerFindScope: (s: ExplorerFindScope) => void;
	searchSeedQuery: string;
	onSearchSeedConsumed: () => void;
	openTabs: EditorTab[];
	replaceInActiveBuffer: (
		rootKey: string,
		rel: string,
		fn: (text: string) => { text: string; count: number },
	) => Promise<{ handled: boolean; count: number }>;
	onOpenMatchAtLine: (
		rel: string,
		rootKey: string,
		line: number,
		selection?: { startColumn: number; endColumn: number },
	) => void;
	onAfterContentReplace: () => void;
	onAddCursorsAtMatches: (
		rel: string,
		rootKey: string,
		matches: Array<{ line: number; startColumn: number; endColumn: number }>,
	) => void;
	showTransientToast: (ok: boolean, text: string) => void;
	rootNameOf: (rootKey: string) => string;
	fileMenuNewFile: () => void;
	revealWorkspaceInOs: (path: string) => void;
	onExplorerOpenFile: (rel: string) => void;
	setWorkspacePickerOpen: (v: boolean) => void;
	openSettingsPage: (nav: SettingsNavId) => void;
	folders: YunaFolder[];
	referenceActionBusy: boolean;
	onAddReferenceFolder: (absPath: string) => Promise<boolean>;
	onRemoveReferenceFolder: (rootKey: string) => Promise<boolean>;
	reorderReferences: (orderedRootKeys: string[]) => Promise<unknown>;
	onExplorerReferenceOpenFile: (rel: string, rootKey: string, opts?: { pinned?: boolean }) => void;
	referencePathStatus: Record<string, Record<string, { xy: string; label: string }>>;
	refreshReferenceStatus: (rootKey: string) => void;
	referencesEditable?: boolean;
	gitPaneProps: EditorGitPaneProps;
	editorSettings?: EditorSettings;
	activeTabId: string | null;
	onActivateOpenEditor: (tabId: string) => void;
	onCloseOpenEditor: (tabId: string) => void;
	onCloseAllOpenEditors: (tabIds: readonly string[]) => void;
	onSaveAllOpenEditors: (tabs: readonly EditorTab[]) => Promise<void> | void;
	savingOpenEditors: boolean;
	onReorderOpenEditors: (fromTabId: string, toTabId: string, position: 'before' | 'after') => void;
	openEditorGroups?: readonly OpenEditorsGroup[];
	onSaveOpenEditorGroup: (groupId: string) => void;
	savingGroupId?: string | null;
	closingGroupId?: string | null;
	onCloseOpenEditorGroup: (groupId: string) => void;
	onUnpinOpenEditor: (tabId: string) => void;
	onDropOpenEditorsExternal: (payload: OpenEditorsExternalDropPayload) => void;
	onToggleEditorGroupLayout: () => void;
	explorerTreeRef: RefObject<WorkspaceExplorerHandle | null>;
	onDontAskExplorerDelete: () => void;
	focusEditor: () => void;
	isReadonlyRel: (rootKey: string, rel: string) => boolean;
};

/** 编辑器左侧栏 props 组装 */
export function useEditorSidebarProps(p: UseEditorSidebarPropsParams): EditorSidebarProps {
	/** 轻提示通道 */
	const { showTransientToast } = p;
	/** 搜索面板轻提示（成功态） */
	const notifySearch = useCallback(
		(msg: string) => showTransientToast(true, msg),
		[showTransientToast],
	);
	/** 资源管理器错误提示（失败态） */
	const notifyError = useCallback(
		(msg: string) => showTransientToast(false, msg),
		[showTransientToast],
	);

	return useMemo(
		() => ({
			shell: p.shell,
			workspace: p.workspace,
			ipcOk: p.ipcOk,
			editorLeftSidebarView: p.editorLeftSidebarView,
			setEditorLeftSidebarView: p.setEditorLeftSidebarView,
			onToggleSidebarCollapsed: p.onToggleSidebarCollapsed,
			editorExplorerCollapsed: p.editorExplorerCollapsed,
			toggleEditorExplorerCollapsed: p.toggleEditorExplorerCollapsed,
			editorSidebarRevealTarget: p.editorSidebarRevealTarget,
			editorExplorerScrollRef: p.editorExplorerScrollRef,
			workspaceExplorerActions: p.workspaceExplorerActions,
			referenceActionDeps: p.referenceActionDeps,
			explorerClipboard: p.explorerClipboard,
			setExplorerClipboard: p.setExplorerClipboard,
			explorerFindScope: p.explorerFindScope,
			setExplorerFindScope: p.setExplorerFindScope,
			searchSeedQuery: p.searchSeedQuery,
			onSearchSeedConsumed: p.onSearchSeedConsumed,
			openTabs: p.openTabs,
			replaceInActiveBuffer: p.replaceInActiveBuffer,
			onOpenMatchAtLine: p.onOpenMatchAtLine,
			onAfterContentReplace: p.onAfterContentReplace,
			onAddCursorsAtMatches: p.onAddCursorsAtMatches,
			// info 轻提示通道适配：搜索面板仅需 (msg) 入参（成功态提示 ok=true）
			notifySearch,
			rootNameOf: p.rootNameOf,
			fileMenuNewFile: p.fileMenuNewFile,
			revealWorkspaceInOs: p.revealWorkspaceInOs,
			onExplorerOpenFile: p.onExplorerOpenFile,
			setWorkspacePickerOpen: p.setWorkspacePickerOpen,
			openSettingsPage: p.openSettingsPage,
			folders: p.folders,
			referenceActionBusy: p.referenceActionBusy,
			onAddReferenceFolder: p.onAddReferenceFolder,
			onRemoveReferenceFolder: p.onRemoveReferenceFolder,
			onReorderReferenceFolders: p.reorderReferences,
			onExplorerReferenceOpenFile: p.onExplorerReferenceOpenFile,
			referencePathStatus: p.referencePathStatus,
			onRefreshReferenceStatus: p.refreshReferenceStatus,
			referenceRootsEditable: p.referencesEditable,
			// info 资源管理器错误提示（粘贴部分失败汇总）复用全局 toast 通道
			notifyError,
			gitPaneProps: p.gitPaneProps,
			editorSettings: p.editorSettings,
			activeTabId: p.activeTabId,
			onActivateOpenEditor: p.onActivateOpenEditor,
			onCloseOpenEditor: p.onCloseOpenEditor,
			onCloseAllOpenEditors: p.onCloseAllOpenEditors,
			onSaveAllOpenEditors: p.onSaveAllOpenEditors,
			savingOpenEditors: p.savingOpenEditors,
			onReorderOpenEditors: p.onReorderOpenEditors,
			openEditorGroups: p.openEditorGroups,
			onSaveOpenEditorGroup: p.onSaveOpenEditorGroup,
			savingGroupId: p.savingGroupId,
			closingGroupId: p.closingGroupId,
			onCloseOpenEditorGroup: p.onCloseOpenEditorGroup,
			onUnpinOpenEditor: p.onUnpinOpenEditor,
			onDropOpenEditorsExternal: p.onDropOpenEditorsExternal,
			isReadonlyRel: p.isReadonlyRel,
			onNewUntitledFile: p.fileMenuNewFile,
			onToggleEditorGroupLayout: p.onToggleEditorGroupLayout,
			explorerTreeRef: p.explorerTreeRef,
			onDontAskExplorerDelete: p.onDontAskExplorerDelete,
			focusEditor: p.focusEditor,
		}),
		[
			p.shell,
			p.workspace,
			p.ipcOk,
			p.editorLeftSidebarView,
			p.setEditorLeftSidebarView,
			p.onToggleSidebarCollapsed,
			p.editorExplorerCollapsed,
			p.toggleEditorExplorerCollapsed,
			p.editorSidebarRevealTarget,
			p.editorExplorerScrollRef,
			p.workspaceExplorerActions,
			p.referenceActionDeps,
			p.explorerClipboard,
			p.setExplorerClipboard,
			p.explorerFindScope,
			p.setExplorerFindScope,
			p.searchSeedQuery,
			p.onSearchSeedConsumed,
			p.openTabs,
			p.replaceInActiveBuffer,
			p.onOpenMatchAtLine,
			p.onAfterContentReplace,
			p.onAddCursorsAtMatches,
			notifySearch,
			notifyError,
			p.rootNameOf,
			p.fileMenuNewFile,
			p.revealWorkspaceInOs,
			p.onExplorerOpenFile,
			p.setWorkspacePickerOpen,
			p.openSettingsPage,
			p.folders,
			p.referenceActionBusy,
			p.onAddReferenceFolder,
			p.onRemoveReferenceFolder,
			p.reorderReferences,
			p.onExplorerReferenceOpenFile,
			p.referencePathStatus,
			p.refreshReferenceStatus,
			p.referencesEditable,
			p.gitPaneProps,
			p.editorSettings,
			p.activeTabId,
			p.onActivateOpenEditor,
			p.onCloseOpenEditor,
			p.onCloseAllOpenEditors,
			p.onSaveAllOpenEditors,
			p.savingOpenEditors,
			p.onReorderOpenEditors,
			p.openEditorGroups,
			p.onSaveOpenEditorGroup,
			p.savingGroupId,
			p.closingGroupId,
			p.onCloseOpenEditorGroup,
			p.onUnpinOpenEditor,
			p.onDropOpenEditorsExternal,
			p.isReadonlyRel,
			p.onToggleEditorGroupLayout,
			p.explorerTreeRef,
			p.onDontAskExplorerDelete,
			p.focusEditor,
		],
	);
}
