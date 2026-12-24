import type { EditorLeftSidebarProps } from '../../../../../../../../agent-chat/src/components/sidebar/editorLeftSidebarTypes';
import type { WorkspaceExplorerActionDeps } from '../../../../../../../../agent-chat/src/hooks/useWorkspaceExplorerActions';

/** shell 句柄（非空别名） */
type Shell = NonNullable<Window['yunaShell']>;

/** 视图枚举 */
type View = EditorLeftSidebarProps['editorLeftSidebarView'];

/** 冒烟夹具入参 */
interface SmokeFixtureParams {
	/** 当前视图 */
	view: View;
	/** 切换视图 */
	setView: (v: View) => void;
	/** shell 是否就绪 */
	withShell: boolean;
}

/** 构造侧栏冒烟渲染所需的最小 props（回调全部为 jest.fn） */
export function buildEditorLeftSidebarProps({ view, setView, withShell }: SmokeFixtureParams): EditorLeftSidebarProps {
	const shell = withShell
		? ({
				invoke: jest.fn(async () => ({ ok: true })),
				getPathForFile: jest.fn(() => null),
			} as unknown as Shell)
		: undefined;
	const workspace = withShell ? 'D:/ws' : null;
	const gitPaneProps: EditorLeftSidebarProps['gitPaneProps'] = {
		shell,
		folders: [],
		hasShellAndWorkspace: withShell,
		onExplorerOpenFile: jest.fn(),
		onExplorerReferenceOpenFile: jest.fn(),
		setWorkspacePickerOpen: jest.fn(),
		onGitActionError: jest.fn(),
		onGitActionInfo: jest.fn(),
		onOpenScmDiff: jest.fn(),
		onOpenScmReferenceDiff: jest.fn(),
		onOpenScmMergeEditor: jest.fn(),
		onOpenCommitFile: jest.fn(),
		onOpenScmFileHead: jest.fn(),
		onOpenScmMultiDiff: jest.fn(),
		activeRel: '',
		activeRootKey: 'main',
	};
	return {
		shell,
		workspace,
		ipcOk: 'ipc-ok',
		editorLeftSidebarView: view,
		setEditorLeftSidebarView: setView,
		editorExplorerCollapsed: false,
		toggleEditorExplorerCollapsed: jest.fn(),
		editorSidebarRevealTarget: null,
		editorExplorerScrollRef: { current: null },
		workspaceExplorerActions: null,
		referenceActionDeps: {} as unknown as WorkspaceExplorerActionDeps,
		explorerClipboard: null,
		setExplorerClipboard: jest.fn(),
		explorerFindScope: null,
		setExplorerFindScope: jest.fn(),
		searchSeedQuery: '',
		onSearchSeedConsumed: jest.fn(),
		openTabs: [],
		replaceInActiveBuffer: async () => ({ handled: false, count: 0 }),
		onOpenMatchAtLine: jest.fn(),
		onAfterContentReplace: jest.fn(),
		onAddCursorsAtMatches: jest.fn(),
		notifySearch: jest.fn(),
		rootNameOf: () => 'main',
		fileMenuNewFile: jest.fn(),
		revealWorkspaceInOs: jest.fn(),
		onExplorerOpenFile: jest.fn(),
		setWorkspacePickerOpen: jest.fn(),
		openSettingsPage: jest.fn(),
		folders: [],
		referenceActionBusy: false,
		onAddReferenceFolder: async () => true,
		onRemoveReferenceFolder: async () => true,
		onReorderReferenceFolders: async () => undefined,
		onExplorerReferenceOpenFile: jest.fn(),
		referencePathStatus: {},
		onRefreshReferenceStatus: jest.fn(),
		gitPaneProps,
		editorSettings: undefined,
		activeTabId: null,
		onActivateOpenEditor: jest.fn(),
		onCloseOpenEditor: jest.fn(),
		onCloseAllOpenEditors: jest.fn(),
		onSaveAllOpenEditors: jest.fn(),
		savingOpenEditors: false,
		savingGroupId: null,
		closingGroupId: null,
		onReorderOpenEditors: jest.fn(),
		openEditorGroups: [],
		onSaveOpenEditorGroup: jest.fn(),
		onCloseOpenEditorGroup: jest.fn(),
		onUnpinOpenEditor: jest.fn(),
		onDropOpenEditorsExternal: jest.fn(),
		onNewUntitledFile: jest.fn(),
		onToggleEditorGroupLayout: jest.fn(),
		explorerTreeRef: { current: null },
		onDontAskExplorerDelete: jest.fn(),
		focusEditor: jest.fn(),
		referenceRootsEditable: undefined,
		notifyError: jest.fn(),
		isReadonlyRel: undefined,
	};
}
