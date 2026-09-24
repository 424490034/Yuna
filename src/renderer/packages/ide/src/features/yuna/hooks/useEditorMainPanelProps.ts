import { useCallback, useMemo, type Dispatch, type SetStateAction } from 'react';
import type { EditorMainPanelProps } from '../components/editor/EditorMainPanel';
import type { EditorTab } from '../components/editor/EditorTabBar';

export type UseEditorMainPanelPropsParams = Omit<
	EditorMainPanelProps,
	| 'openWorkspacePicker'
	| 'onEditorValueChange'
	| 'onLoadFile'
	| 'onSaveFile'
	| 'appendEditorTerminal'
	| 'onNewMiseTerminal'
	| 'onSelectTab'
> & {
	setWorkspacePickerOpen: Dispatch<SetStateAction<boolean>>;
	onLoadFile: () => void | Promise<void>;
	onSaveFile: () => void | Promise<void>;
	appendEditorTerminal: (opts?: { cwdRel?: string; mise?: boolean }) => void | Promise<void>;
	/** 新建 mise 终端（注入 CodeCli 工具环境） */
	onNewMiseTerminal: () => void | Promise<void>;
	onSelectTab: (id: string) => void | Promise<void>;
	setEditorValue: Dispatch<SetStateAction<string>>;
	setOpenTabs: Dispatch<SetStateAction<EditorTab[]>>;
};

export function useEditorMainPanelProps({
	setWorkspacePickerOpen,
	onLoadFile: onLoadFileIn,
	onSaveFile: onSaveFileIn,
	appendEditorTerminal: appendEditorTerminalIn,
	onNewMiseTerminal: onNewMiseTerminalIn,
	setEditorValue,
	setOpenTabs,
	onSelectTab: onSelectTabIn,
	...er
}: UseEditorMainPanelPropsParams): EditorMainPanelProps {
	const openWorkspacePicker = useCallback(() => setWorkspacePickerOpen(true), [setWorkspacePickerOpen]);

	const onLoadFile = useCallback(() => {
		void onLoadFileIn();
	}, [onLoadFileIn]);

	const onSaveFile = useCallback(() => {
		void onSaveFileIn();
	}, [onSaveFileIn]);

	const appendEditorTerminal = useCallback(
		(opts?: { cwdRel?: string; mise?: boolean }) => {
			void appendEditorTerminalIn(opts);
		},
		[appendEditorTerminalIn]
	);

	// 新建 mise 终端回调（注入 CodeCli 工具环境）
	const onNewMiseTerminal = useCallback(() => {
		void onNewMiseTerminalIn();
	}, [onNewMiseTerminalIn]);

	const onSelectTab = useCallback(
		(id: string) => {
			void onSelectTabIn(id);
		},
		[onSelectTabIn]
	);

	const onEditorValueChange = useCallback(
		(value: string) => {
			// info 值未变化时跳过（readOnly 回显等场景），防止假 dirty 引发占位内容落盘
			if (value === er.editorValue) {
				return;
			}
			setEditorValue(value);
			const fp = er.filePath.trim();
			// info 置 dirty 同时把最新内容写入该 tab 的 draft，切页回来可恢复，避免全局单值覆盖丢失
			setOpenTabs((prev) =>
				prev.map((tab) => (tab.filePath === fp ? { ...tab, dirty: true, draft: value } : tab))
			);
		},
		[setEditorValue, setOpenTabs, er.filePath, er.editorValue]
	);

	return useMemo(
		() => ({
			t: er.t,
			openTabs: er.openTabs,
			activeTabId: er.activeTabId,
			onCloseTab: er.onCloseTab,
			showEditorPlanDocumentInCenter: er.showEditorPlanDocumentInCenter,
			showEditorTeamWorkflowInCenter: er.showEditorTeamWorkflowInCenter,
			planFileRelPath: er.planFileRelPath,
			planFilePath: er.planFilePath,
			editorPlanBuildModelId: er.editorPlanBuildModelId,
			setEditorPlanBuildModelId: er.setEditorPlanBuildModelId,
			modelPickerItems: er.modelPickerItems,
			planReviewIsBuilt: er.planReviewIsBuilt,
			awaitingReply: er.awaitingReply,
			editorCenterPlanCanBuild: er.editorCenterPlanCanBuild,
			onPlanBuild: er.onPlanBuild,
			editorCenterPlanMarkdown: er.editorCenterPlanMarkdown,
			filePath: er.filePath,
			markdownPaneMode: er.markdownPaneMode,
			setMarkdownPaneMode: er.setMarkdownPaneMode,
			showPlanFileEditorChrome: er.showPlanFileEditorChrome,
			editorPlanFileIsBuilt: er.editorPlanFileIsBuilt,
			onExecutePlanFromEditor: er.onExecutePlanFromEditor,
			markdownPreviewContent: er.markdownPreviewContent,
			activeEditorInlineDiff: er.activeEditorInlineDiff,
			monacoChromeTheme: er.monacoChromeTheme,
			monacoOriginalDocumentPath: er.monacoOriginalDocumentPath,
			monacoDocumentPath: er.monacoDocumentPath,
			editorValue: er.editorValue,
			onMonacoMount: er.onMonacoMount,
			onMonacoDiffMount: er.onMonacoDiffMount,
			editorSettings: er.editorSettings,
			editorTerminalVisible: er.editorTerminalVisible,
			beginResizeEditorTerminal: er.beginResizeEditorTerminal,
			editorTerminalHeightPx: er.editorTerminalHeightPx,
			editorTerminalSessions: er.editorTerminalSessions,
			activeEditorTerminalId: er.activeEditorTerminalId,
			setActiveEditorTerminalId: er.setActiveEditorTerminalId,
			closeEditorTerminalSession: er.closeEditorTerminalSession,
			closeEditorTerminalPanel: er.closeEditorTerminalPanel,
			onEditorTerminalSessionExit: er.onEditorTerminalSessionExit,
			teamSession: er.teamSession,
			selectedTeamTaskId: er.selectedTeamTaskId,
			onSelectTeamTask: er.onSelectTeamTask,
			workspaceRoot: er.workspaceRoot,
			onOpenTeamAgentFile: er.onOpenTeamAgentFile,
			onOpenFileAtLocation: er.onOpenFileAtLocation,
			revertedPaths: er.revertedPaths,
			revertedChangeKeys: er.revertedChangeKeys,
			openWorkspacePicker,
			onLoadFile,
			onSaveFile,
			saveInProgress: er.saveInProgress,
			appendEditorTerminal,
			onNewMiseTerminal,
			onSelectTab,
			onEditorValueChange,
		}),
		[
			appendEditorTerminal,
			onNewMiseTerminal,
			onEditorValueChange,
			onLoadFile,
			onSaveFile,
			onSelectTab,
			openWorkspacePicker,
			er.activeEditorInlineDiff,
			er.activeTabId,
			er.awaitingReply,
			er.beginResizeEditorTerminal,
			er.closeEditorTerminalPanel,
			er.closeEditorTerminalSession,
			er.editorCenterPlanCanBuild,
			er.editorCenterPlanMarkdown,
			er.onSelectTeamTask,
			er.editorPlanBuildModelId,
			er.editorPlanFileIsBuilt,
			er.editorSettings,
			er.editorTerminalHeightPx,
			er.editorTerminalSessions,
			er.editorTerminalVisible,
			er.editorValue,
			er.filePath,
			er.markdownPaneMode,
			er.markdownPreviewContent,
			er.modelPickerItems,
			er.monacoChromeTheme,
			er.monacoDocumentPath,
			er.monacoOriginalDocumentPath,
			er.onCloseTab,
			er.onEditorTerminalSessionExit,
			er.onExecutePlanFromEditor,
			er.onMonacoDiffMount,
			er.onMonacoMount,
			er.onPlanBuild,
			er.openTabs,
			er.onOpenTeamAgentFile,
			er.onOpenFileAtLocation,
			er.saveInProgress,
			er.planFilePath,
			er.planFileRelPath,
			er.planReviewIsBuilt,
			er.revertedChangeKeys,
			er.revertedPaths,
			er.setActiveEditorTerminalId,
			er.setEditorPlanBuildModelId,
			er.setMarkdownPaneMode,
			er.selectedTeamTaskId,
			er.showEditorPlanDocumentInCenter,
			er.showEditorTeamWorkflowInCenter,
			er.showPlanFileEditorChrome,
			er.t,
			er.teamSession,
			er.workspaceRoot,
			er.activeEditorTerminalId,
		]
	);
}
