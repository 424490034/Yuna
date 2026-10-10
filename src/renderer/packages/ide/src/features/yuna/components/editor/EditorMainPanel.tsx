import '../../utils/monacoSetup';
import '../../styles/editor-layout.css';
import { memo, useRef, useState, type MouseEventHandler, type ReactNode } from 'react';
import { PtyTerminalView } from './PtyTerminalView';
import { ExtWorkbenchDock } from './ExtWorkbenchDock';
import { NewTerminalMenu } from '../menus/NewTerminalMenu';
import { IconCloseSmall, IconPlus } from '../common/icons';
import type { TFunction } from '../../i18n';
import type { EditorPtySession } from '../../hooks/useEditorTabs';
import { EDITOR_TERMINAL_H_MAX_RATIO, EDITOR_TERMINAL_H_MIN } from '../../hooks/useEditorTabs';
import type { TeamSessionState } from '../../hooks/useTeamSession';
import { BrandLogo } from '../common/BrandLogo';

/**
 * 编辑器主面板：编辑器 zone（分组网格）+ 底部 Panel zone（终端）。
 * 分组网格节点由上层装配传入（EditorPartGrid）；终端 xterm/PTY 逻辑不变，仅独立成区。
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
	// 新建终端下拉菜单开关状态
	const [terminalMenuOpen, setTerminalMenuOpen] = useState(false);
	// 「+」按钮外层包裹引用（菜单 portal 渲染在包裹外，点击外部关闭由 NewTerminalMenu 统一处理）
	const terminalMenuWrapRef = useRef<HTMLDivElement | null>(null);

	return (
		<main className="ref-center ref-center--editor-workspace ref-center--editor-shell" aria-label={t('app.editorWorkspaceMainAria')}>
			<div className="ref-editor-center-split">
				{/* 编辑器 zone：分组网格 + 空态覆盖 */}
				<div className="ref-editor-split-top">
					{editorPartGrid}
					{emptyStateOverlay}
				</div>
				{/* Panel zone：终端（与编辑器网格解耦） */}
				{editorTerminalVisible ? (
					<>
						<div
							className="ref-editor-terminal-resize-handle"
							role="separator"
							aria-orientation="horizontal"
							aria-label={t('app.resizeEditorTerminalAria')}
							title={t('app.resizeEditorTerminalTitle')}
							onMouseDown={beginResizeEditorTerminal}
						/>
						<div
							className="ref-editor-split-bottom"
							style={{
								flex: `0 0 ${editorTerminalHeightPx}px`,
								minHeight: EDITOR_TERMINAL_H_MIN,
								maxHeight: `${Math.floor(window.innerHeight * EDITOR_TERMINAL_H_MAX_RATIO)}px`,
							}}
						>
							<div className="ref-editor-panel-terminal-tabs">
								<div className="ref-editor-terminal-tabs-scroll" role="tablist" aria-label={t('app.terminalTab')}>
									{editorTerminalSessions.map((session) => {
										const isActive = session.id === activeEditorTerminalId;
										return (
											<div key={session.id} className={`ref-editor-terminal-tab ${isActive ? 'is-active' : ''}`} role="presentation">
												<button
													type="button"
													role="tab"
													aria-selected={isActive}
													className="ref-editor-terminal-tab-main"
													onClick={() => setActiveEditorTerminalId(session.id)}
												>
													{session.title}
												</button>
												<button
													type="button"
													className="ref-editor-terminal-tab-close"
													aria-label={t('app.closeTerminalTab')}
													onClick={(event) => {
														event.stopPropagation();
														closeEditorTerminalSession(session.id);
													}}
												>
													<IconCloseSmall />
												</button>
											</div>
										);
									})}
								</div>
								<span className="ref-editor-panel-tab-spacer" aria-hidden />
								{/* 新建终端下拉菜单（常规 / mise） */}
								<div className="ref-menu-dropdown-wrap" ref={terminalMenuWrapRef}>
									<button
										type="button"
										className={`ref-editor-terminal-icon-btn ${terminalMenuOpen ? 'is-active' : ''}`}
										title={t('app.newTerminalTitle')}
										aria-label={t('app.menuNewTerminal')}
										aria-haspopup="menu"
										aria-expanded={terminalMenuOpen}
										onClick={() => setTerminalMenuOpen((prev) => !prev)}
									>
										<IconPlus />
									</button>
									{terminalMenuOpen ? (
										<NewTerminalMenu
											anchorEl={terminalMenuWrapRef.current}
											onClose={() => setTerminalMenuOpen(false)}
											onNewTerminal={appendEditorTerminal}
											onNewMiseTerminal={onNewMiseTerminal}
										/>
									) : null}
								</div>
								<button
									type="button"
									className="ref-editor-terminal-icon-btn"
									title={t('app.closeTerminalPanel')}
									aria-label={t('app.closeTerminalPanel')}
									onClick={closeEditorTerminalPanel}
								>
									<IconCloseSmall />
								</button>
							</div>
							<div className="ref-editor-terminal-stack">
								{editorTerminalSessions.map((session) => (
									<div key={session.id} className={`ref-editor-terminal-pane ${session.id === activeEditorTerminalId ? 'is-active' : ''}`}>
										<PtyTerminalView
											sessionId={session.id}
											active={session.id === activeEditorTerminalId}
											compactChrome
											onSessionExit={() => onEditorTerminalSessionExit(session.id)}
										/>
									</div>
								))}
							</div>
						</div>
					</>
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
