import { useCallback, useMemo, type Dispatch, type SetStateAction, type ReactNode } from 'react';
import type { EditorMainPanelProps } from '../components/editor/EditorMainPanel';

export type UseEditorMainPanelPropsParams = Omit<
	EditorMainPanelProps,
	| 'openWorkspacePicker'
	| 'appendEditorTerminal'
	| 'onNewMiseTerminal'
> & {
	setWorkspacePickerOpen: Dispatch<SetStateAction<boolean>>;
	appendEditorTerminal: (opts?: { cwdRel?: string; mise?: boolean }) => void | Promise<void>;
	/** 新建 mise 终端（注入 CodeCli 工具环境） */
	onNewMiseTerminal: () => void | Promise<void>;
};

/** 归一化 EditorMainPanel props（异步回调转同步 void，注入打开工作区选择器） */
export function useEditorMainPanelProps({
	setWorkspacePickerOpen,
	appendEditorTerminal: appendEditorTerminalIn,
	onNewMiseTerminal: onNewMiseTerminalIn,
	...er
}: UseEditorMainPanelPropsParams): EditorMainPanelProps {
	const openWorkspacePicker = useCallback(() => setWorkspacePickerOpen(true), [setWorkspacePickerOpen]);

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

	return useMemo(
		() => ({
			t: er.t,
			editorPartGrid: er.editorPartGrid,
			emptyStateOverlay: er.emptyStateOverlay,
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
			revertedPaths: er.revertedPaths,
			revertedChangeKeys: er.revertedChangeKeys,
			folders: er.folders,
			workspace: er.workspace,
			onOpenProblem: er.onOpenProblem,
			onDetachSession: er.onDetachSession,
			openWorkspacePicker,
			appendEditorTerminal,
			onNewMiseTerminal,
		}),
		[
			appendEditorTerminal,
			onNewMiseTerminal,
			openWorkspacePicker,
			er.activeEditorTerminalId,
			er.beginResizeEditorTerminal,
			er.closeEditorTerminalPanel,
			er.closeEditorTerminalSession,
			er.editorPartGrid,
			er.emptyStateOverlay,
			er.editorTerminalHeightPx,
			er.editorTerminalSessions,
			er.editorTerminalVisible,
			er.onEditorTerminalSessionExit,
			er.onSelectTeamTask,
			er.revertedChangeKeys,
			er.revertedPaths,
			er.folders,
			er.workspace,
			er.onOpenProblem,
			er.onDetachSession,
			er.selectedTeamTaskId,
			er.setActiveEditorTerminalId,
			er.t,
			er.teamSession,
			er.workspaceRoot,
		]
	);
}

export type { ReactNode };
