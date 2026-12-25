import '../../../../../../agent-chat/src/utils/monacoSetup';
import '../../styles/editor-layout.css';
import { memo, type MouseEventHandler, type ReactNode } from 'react';
import { ExtWorkbenchDock } from './ExtWorkbenchDock';
import { EditorBottomPanel } from './debugPanel/EditorBottomPanel';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import type { EditorPtySession } from '../../../../../../agent-chat/src/hooks/useEditorTabs';
import type { TeamSessionState } from '../../../../../../agent-chat/src/hooks/teamSessionTypes';
import type { YunaFolder } from '../../../../../../agent-chat/src/utils/workspaceFolders';
import { EditorEmptyStateOverlay } from './EditorEmptyStateOverlay';

export { EditorEmptyStateOverlay };

/**
 * 编辑器主面板：编辑器 zone（分组网格）+ 底部 Panel zone（终端 / Debug）。
 * 分组网格节点由上层装配传入（EditorPartGrid）；底栏标签与内容由 EditorBottomPanel 承载。
 */
export type EditorMainPanelProps = {
	t: TFunction;
	/** 编辑器分组网格装配节点（EditorPartGrid + 单例覆盖层，由上层组装） */
	editorPartGrid: ReactNode;
	/** 编辑器区完全为空时的引导覆盖（打开工作区按钮；null 不显示） */
	emptyStateOverlay?: ReactNode;
	openWorkspacePicker: () => void;
	// ---- 终端 Panel zone（xterm/PTY 逻辑不变） ----
	editorTerminalVisible: boolean;
	beginResizeEditorTerminal: MouseEventHandler<HTMLDivElement>;
	editorTerminalHeightPx: number;
	editorTerminalSessions: EditorPtySession[];
	activeEditorTerminalId: string | null;
	setActiveEditorTerminalId: (id: string) => void;
	closeEditorTerminalSession: (id: string) => void;
	appendEditorTerminal: (opts?: { cwdRel?: string; mise?: boolean }) => void;
	/** 新建 mise 终端（注入 CodeCli 工具环境） */
	onNewMiseTerminal: () => void;
	closeEditorTerminalPanel: () => void;
	onEditorTerminalSessionExit: (id: string) => void;
	teamSession: TeamSessionState | null;
	selectedTeamTaskId: string | null;
	onSelectTeamTask: (taskId: string) => void;
	workspaceRoot: string | null;
	revertedPaths: ReadonlySet<string>;
	revertedChangeKeys: ReadonlySet<string>;
	/** 多根 folder 列表（底部 Problems 面板数据源；缺省不启用） */
	folders?: YunaFolder[];
	/** 工作区路径（底部 Problems 面板归属聚合） */
	workspace?: string | null;
	/** 点击 Problems 行跳转编辑器（缺省不写跳转） */
	onOpenProblem?: (rel: string, rootKey: string, line: number) => void;
	/**
	 * 终端会话拖出为独立终端窗口时从面板会话列表移除（可选接线；
	 * 缺省时会话保留在面板列表，独立窗口经全局会话表同样可见）。
	 */
	onDetachSession?: (sessionId: string) => void;
};

export const EditorMainPanel = memo(function EditorMainPanel({
	t,
	editorPartGrid,
	emptyStateOverlay,
	editorTerminalVisible,
	beginResizeEditorTerminal,
	editorTerminalHeightPx,
	editorTerminalSessions,
	activeEditorTerminalId,
	setActiveEditorTerminalId,
	closeEditorTerminalSession,
	appendEditorTerminal,
	onNewMiseTerminal,
	closeEditorTerminalPanel,
	onEditorTerminalSessionExit,
	onDetachSession,
	folders,
	workspace,
	onOpenProblem,
}: EditorMainPanelProps) {
	return (
		<main className="ref-center ref-center--editor-workspace ref-center--editor-shell" aria-label={t('app.editorWorkspaceMainAria')}>
			<div className="ref-editor-center-split">
				{/* 编辑器 zone：分组网格 + 空态覆盖 */}
				<div className="ref-editor-split-top">
					{editorPartGrid}
					{emptyStateOverlay}
				</div>
				{/* Panel zone：终端会话标签 + 固定 Debug 标签（与编辑器网格解耦） */}
				{editorTerminalVisible ? (
					<EditorBottomPanel
						t={t}
						heightPx={editorTerminalHeightPx}
						beginResize={beginResizeEditorTerminal}
						sessions={editorTerminalSessions}
						activeSessionId={activeEditorTerminalId}
						selectSession={setActiveEditorTerminalId}
						closeSession={closeEditorTerminalSession}
						appendTerminal={appendEditorTerminal}
						onNewMiseTerminal={onNewMiseTerminal}
						closePanel={closeEditorTerminalPanel}
						onSessionExit={onEditorTerminalSessionExit}
						onDetachSession={onDetachSession}
						folders={folders}
						workspace={workspace}
						onOpenProblem={onOpenProblem}
					/>
				) : null}
				{/* 扩展宿主 workbench 停靠占位：仅作为「编辑器布局已挂载」的开关（display:contents 不占盒子），
				    官方状态栏部件本体由容器以工作台级底部通栏承载 */}
				<ExtWorkbenchDock />
			</div>
		</main>
	);
});
