import '../../utils/monacoSetup';
import '../../styles/editor-layout.css';
import { memo, type MouseEventHandler, type ReactNode } from 'react';
import { ExtWorkbenchDock } from './ExtWorkbenchDock';
import { EditorBottomPanel } from './debugPanel/EditorBottomPanel';
import type { TFunction } from '../../i18n';
import type { EditorPtySession } from '../../hooks/useEditorTabs';
import type { TeamSessionState } from '../../hooks/useTeamSession';
import { BrandLogo } from '../common/BrandLogo';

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
					/>
				) : null}
				{/* 扩展宿主 workbench 停靠占位：仅作为「编辑器布局已挂载」的开关（display:contents 不占盒子），
				    官方状态栏部件本体由容器以工作台级底部通栏承载 */}
				<ExtWorkbenchDock />
			</div>
		</main>
	);
});

/** 空态引导（打开工作区）覆盖层（由上层按需渲染） */
export function EditorEmptyStateOverlay({ t, openWorkspacePicker }: { t: TFunction; openWorkspacePicker: () => void }) {
	return (
		<div className="ref-editor-empty-state">
			<div className="ref-editor-empty-card">
				<BrandLogo className="ref-editor-empty-logo" size={28} />
				<div className="ref-editor-empty-copy">
					<strong className="ref-editor-empty-title">{t('app.editorEmptyTitle')}</strong>
					<p className="ref-editor-empty-description">{t('app.editorEmptyDescription')}</p>
				</div>
				<button type="button" className="ref-open-workspace ref-open-workspace--inline" onClick={openWorkspacePicker}>
					{t('app.openWorkspace')}
				</button>
			</div>
		</div>
	);
}
