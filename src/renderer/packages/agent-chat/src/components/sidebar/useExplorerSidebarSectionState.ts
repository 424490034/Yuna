import { useCallback, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type RefObject } from 'react';
import { useAppShellGitActions } from '../shell/appShellContexts';
import type { TFunction } from '../../i18n';
import type { EditorSettings } from '../editor/EditorSettingsPanel';
import type { EditorTab } from '../editor/EditorTabBar';
import type { ExplorerFindScope, WorkspaceExplorerHandle } from '../../explorer/types';
import { useExplorerUndoKeys } from '../../explorer/useExplorerUndoKeys';
import {
	getExplorerUndoJournalSnapshot,
	subscribeExplorerUndoJournal,
} from '../../explorer/explorerUndoJournal';
import { MAIN_ROOT_KEY, type YunaFolder } from '../../utils/workspaceFolders';
import {
	buildExplorerHeaderMenuItems,
	collectSidebarReferenceDropPaths,
	folderAbsPathOf,
	isSidebarTreeDropTarget,
	shouldPreventSidebarDragOver,
} from './editorExplorerSidebarUtils';

/** shell 句柄（非空别名） */
type Shell = NonNullable<Window['yunaShell']>;

/** 侧栏视图枚举 */
type EditorLeftSidebarView = 'explorer' | 'search' | 'git' | 'extensions' | 'problems';

/** 资源管理器分节状态入参 */
interface UseExplorerSidebarSectionStateParams {
	t: TFunction;
	shell: Shell | undefined;
	workspace: string | null;
	folders: YunaFolder[];
	editorSettings?: EditorSettings;
	explorerTreeRef: RefObject<WorkspaceExplorerHandle | null>;
	referenceActionBusy: boolean;
	onAddReferenceFolder: (absPath: string) => Promise<boolean>;
	setEditorLeftSidebarView: (v: EditorLeftSidebarView) => void;
	setExplorerFindScope: (s: ExplorerFindScope) => void;
	setWorkspacePickerOpen: (v: boolean) => void;
	revealWorkspaceInOs: (path: string) => void;
	onNewUntitledFile: () => void;
	onToggleEditorGroupLayout: () => void;
}

/** 资源管理器分节状态与动作（标题菜单、拖入追加参考根、撤销重做、树刷新） */
export function useExplorerSidebarSectionState({
	t,
	shell,
	workspace,
	folders,
	editorSettings,
	explorerTreeRef,
	referenceActionBusy,
	onAddReferenceFolder,
	setEditorLeftSidebarView,
	setExplorerFindScope,
	setWorkspacePickerOpen,
	revealWorkspaceInOs,
	onNewUntitledFile,
	onToggleEditorGroupLayout,
}: UseExplorerSidebarSectionStateParams) {
	// git 刷新动作（资源管理器手动刷新联动 git 徽标重算）
	const { refreshGit } = useAppShellGitActions();
	// shell 与工作区是否就绪
	const hasShellAndWorkspace = Boolean(shell && workspace);
	// 资源管理器标题「…」菜单弹层锚点（null = 收起）
	const [explorerHeaderMenu, setExplorerHeaderMenu] = useState<{ x: number; y: number } | null>(null);
	// 添加参考项目弹层选择器请求进行中
	const [pickerBusy, setPickerBusy] = useState(false);
	// 侧栏空白区拖入追加参考根进行中（防同批次并发请求）
	const rootDropBusyRef = useRef(false);

	/** Open Editors 行绝对路径解析（复用按根拼路径逻辑，供拖出到编辑器区开档） */
	const resolveTabAbsPath = useCallback(
		(tab: EditorTab) => folderAbsPathOf(folders, tab.rootKey ?? MAIN_ROOT_KEY, tab.filePath),
		[folders],
	);

	/** OS 拖入兜底：uri-list 缺失时经 shell 解析文件绝对路径（解析不到返回 null） */
	const resolveDroppedFilePath = useCallback(
		(file: File) => shell?.getPathForFile?.(file) ?? null,
		[shell],
	);

	/** 折叠合并树全部已展开目录（多根单树；与主流多根 collapse all 一致） */
	const collapseAllTrees = useCallback(() => {
		explorerTreeRef.current?.collapseAll();
	}, [explorerTreeRef]);

	/** 手动刷新：git 徽标 + 合并树全量重拉（B10.2 全量重载当前 roots） */
	const refreshAllTrees = useCallback(() => {
		refreshGit();
		explorerTreeRef.current?.refresh();
	}, [refreshGit, explorerTreeRef]);

	/** 撤销/重做菜单执行器（与树键盘共用同一日志执行链路与确认级别） */
	const undoMenu = useExplorerUndoKeys({
		refresh: refreshAllTrees,
		enabled: editorSettings?.explorerEnableUndo !== false,
		confirmUndo: editorSettings?.explorerConfirmUndo,
	});

	/** 日志快照订阅（菜单项可用性随栈变化实时刷新） */
	const undoJournal = useSyncExternalStore(subscribeExplorerUndoJournal, getExplorerUndoJournalSnapshot);

	/** 目录行「在文件夹中查找」：按行所属根置范围并切搜索视图 */
	const handleExplorerFindInFolder = useCallback(
		(dirRel: string, rootKey?: string) => {
			setExplorerFindScope({ rootKey: rootKey ?? 'main', dirRel });
			setEditorLeftSidebarView('search');
		},
		[setExplorerFindScope, setEditorLeftSidebarView]
	);

	/**
	 * 侧栏兜底：拖拽悬停即阻止浏览器默认导航。
	 * 具体投放语义（树根/目录行导入、仓内移动）由资源管理器树内的投放目标处理，本层不做任何添加动作。
	 */
	const handleSidebarDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
		const types = Array.from(e.dataTransfer.types);
		if (shouldPreventSidebarDragOver(types)) {
			e.preventDefault();
		}
	}, []);

	/**
	 * 侧栏空白区拖入：仓外文件夹追加为参考根（树内空白区由树自身承接导入/移动，不在此重复处理）。
	 * 落点位于树容器内时跳过，避免与树内空白区投放语义重叠。
	 */
	const handleSidebarDrop = useCallback(
		(e: DragEvent<HTMLDivElement>) => {
			e.preventDefault();
			if (isSidebarTreeDropTarget(e.target)) {
				return;
			}
			if (rootDropBusyRef.current) {
				return;
			}
			const absPaths = collectSidebarReferenceDropPaths({
				types: Array.from(e.dataTransfer.types),
				files: Array.from(e.dataTransfer.files ?? []),
				hasShellAndWorkspace,
				busy: referenceActionBusy,
				resolveFilePath: (file) => shell?.getPathForFile?.(file as File) ?? null,
			});
			if (absPaths.length === 0) {
				return;
			}
			rootDropBusyRef.current = true;
			void (async () => {
				try {
					for (const absPath of absPaths) {
						await onAddReferenceFolder(absPath);
					}
				} finally {
					rootDropBusyRef.current = false;
				}
			})();
		},
		[hasShellAndWorkspace, referenceActionBusy, shell, onAddReferenceFolder],
	);

	/** "+" 按钮：原生目录选择 → 添加为参考项目 */
	const handlePickReferenceFolder = useCallback(async () => {
		if (!shell || pickerBusy || referenceActionBusy) {
			return;
		}
		setPickerBusy(true);
		try {
			// info 添加参考项目仅需路径：用纯选择语义 pickDirectory，避免 pickFolder 的挂载副作用把所选目录顶成主项目
			const r = (await shell.invoke('workspace:pickDirectory')) as {
				ok?: boolean;
				canceled?: boolean;
				path?: string;
			};
			if (r?.ok && r.path) {
				await onAddReferenceFolder(r.path);
			}
		} finally {
			setPickerBusy(false);
		}
	}, [shell, pickerBusy, referenceActionBusy, onAddReferenceFolder]);

	// 标题「…」菜单项：工作区级操作 + 添加参考项目 + 撤销/重做
	const explorerHeaderMenuItems = useMemo(
		() =>
			buildExplorerHeaderMenuItems({
				t,
				workspace,
				hasShellAndWorkspace,
				referenceActionBusy,
				pickerBusy,
				undoDisabled: editorSettings?.explorerEnableUndo === false,
				canUndo: undoJournal.canUndo,
				canRedo: undoJournal.canRedo,
				revealWorkspaceInOs,
				setWorkspacePickerOpen,
				onAddReference: () => {
					void handlePickReferenceFolder();
				},
				onNewUntitledFile,
				onToggleEditorGroupLayout,
				runUndo: undoMenu.runUndo,
				runRedo: undoMenu.runRedo,
			}),
		[
			t,
			workspace,
			hasShellAndWorkspace,
			referenceActionBusy,
			pickerBusy,
			editorSettings?.explorerEnableUndo,
			undoJournal.canUndo,
			undoJournal.canRedo,
			revealWorkspaceInOs,
			setWorkspacePickerOpen,
			handlePickReferenceFolder,
			onNewUntitledFile,
			onToggleEditorGroupLayout,
			undoMenu.runUndo,
			undoMenu.runRedo,
		],
	);

	return {
		hasShellAndWorkspace,
		explorerHeaderMenu,
		setExplorerHeaderMenu,
		resolveTabAbsPath,
		resolveDroppedFilePath,
		collapseAllTrees,
		refreshAllTrees,
		undoMenu,
		handleExplorerFindInFolder,
		handleSidebarDragOver,
		handleSidebarDrop,
		handlePickReferenceFolder,
		explorerHeaderMenuItems,
	};
}
