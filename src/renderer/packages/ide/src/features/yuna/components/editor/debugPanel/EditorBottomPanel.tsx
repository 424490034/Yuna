/**
 * EditorBottomPanel — 编辑器底栏 Panel：终端会话标签 + 固定 Debug 标签。
 * Debug 标签复用终端面板的开合与高度持久化；终端会话常驻挂载，切到 Debug 不销毁 PTY。
 */

import { memo, useCallback, useRef, useState, useSyncExternalStore, type MouseEventHandler } from 'react';
import { PtyTerminalView } from '../PtyTerminalView';
import { NewTerminalMenu } from '../../menus/NewTerminalMenu';
import { IconCloseSmall, IconPlus } from '../../common/icons';
import { DebugDockPanel } from '../../debugDock/DebugDockPanel';
import { getAcpVisibleThreadId, subscribeAcpStream } from '../../../utils/acpStreamStore';
import { readLocal, writeLocal } from '../../../utils/localStore';
import type { TFunction } from '../../../i18n';
import type { EditorPtySession } from '../../../hooks/useEditorTabs';
import { EDITOR_TERMINAL_H_MAX_RATIO, EDITOR_TERMINAL_H_MIN } from '../../../hooks/useEditorTabs';

/** 底栏活动标签持久化键（与终端高度同属编辑器面板持久化域） */
const EDITOR_PANEL_TAB_KEY = 'yuna:editor-panel-tab-v1';

/** 底栏标签集合 */
type EditorPanelTab = 'terminal' | 'debug';

/** 读取持久化的底栏活动标签（非法值回落终端） */
function readPanelTab(): EditorPanelTab {
	return readLocal(EDITOR_PANEL_TAB_KEY) === 'debug' ? 'debug' : 'terminal';
}

/** 底栏面板入参 */
export interface EditorBottomPanelProps {
	/** 国际化文案 */
	t: TFunction;
	/** 底栏高度（px） */
	heightPx: number;
	/** 拖动分隔条开始调整高度 */
	beginResize: MouseEventHandler<HTMLDivElement>;
	/** 终端会话列表 */
	sessions: EditorPtySession[];
	/** 活动终端会话 id */
	activeSessionId: string | null;
	/** 选中终端会话 */
	selectSession: (id: string) => void;
	/** 关闭某个终端会话 */
	closeSession: (id: string) => void;
	/** 新建终端 */
	appendTerminal: (opts?: { cwdRel?: string; mise?: boolean }) => void;
	/** 新建 mise 终端 */
	onNewMiseTerminal: () => void;
	/** 关闭底栏面板 */
	closePanel: () => void;
	/** 会话退出回调 */
	onSessionExit: (id: string) => void;
}

/** 编辑器底栏面板（终端标签 + 固定 Debug 标签） */
export const EditorBottomPanel = memo(function EditorBottomPanel({
	t,
	heightPx,
	beginResize,
	sessions,
	activeSessionId,
	selectSession,
	closeSession,
	appendTerminal,
	onNewMiseTerminal,
	closePanel,
	onSessionExit,
}: EditorBottomPanelProps) {
	// 当前底栏活动标签（切换即持久化，重开面板保持上次选择）
	const [activeTab, setActiveTab] = useState<EditorPanelTab>(readPanelTab);
	// 新建终端下拉菜单开关状态
	const [terminalMenuOpen, setTerminalMenuOpen] = useState(false);
	// 「+」按钮外层包裹引用（菜单 portal 定位用）
	const terminalMenuWrapRef = useRef<HTMLDivElement | null>(null);
	// 当前查看线程 id（Debug 面板数据作用域；线程切换经外部 store 通知）
	const threadId = useSyncExternalStore(subscribeAcpStream, getAcpVisibleThreadId, () => null);

	/** 切换底栏标签并写入本地持久化 */
	const selectTab = useCallback((tab: EditorPanelTab) => {
		setActiveTab(tab);
		writeLocal(EDITOR_PANEL_TAB_KEY, tab);
	}, []);

	/** 选中终端会话（同时切回终端标签） */
	const selectTerminalTab = useCallback(
		(id: string) => {
			selectTab('terminal');
			selectSession(id);
		},
		[selectTab, selectSession]
	);

	return (
		<>
			{/* 高度调整分隔条（与终端面板既有行为一致） */}
			<div
				className="ref-editor-terminal-resize-handle"
				role="separator"
				aria-orientation="horizontal"
				aria-label={t('app.resizeEditorTerminalAria')}
				title={t('app.resizeEditorTerminalTitle')}
				onMouseDown={beginResize}
			/>
			<div
				className="ref-editor-split-bottom"
				style={{
					flex: `0 0 ${heightPx}px`,
					minHeight: EDITOR_TERMINAL_H_MIN,
					maxHeight: `${Math.floor(window.innerHeight * EDITOR_TERMINAL_H_MAX_RATIO)}px`,
				}}
			>
				<div className="ref-editor-panel-terminal-tabs">
					<div className="ref-editor-terminal-tabs-scroll" role="tablist" aria-label={t('app.terminalTab')}>
						{sessions.map((session) => {
							const isActive = activeTab === 'terminal' && session.id === activeSessionId;
							return (
								<div key={session.id} className={`ref-editor-terminal-tab ${isActive ? 'is-active' : ''}`} role="presentation">
									<button
										type="button"
										role="tab"
										aria-selected={isActive}
										className="ref-editor-terminal-tab-main"
										onClick={() => selectTerminalTab(session.id)}
									>
										{session.title}
									</button>
									<button
										type="button"
										className="ref-editor-terminal-tab-close"
										aria-label={t('app.closeTerminalTab')}
										onClick={(event) => {
											event.stopPropagation();
											closeSession(session.id);
										}}
									>
										<IconCloseSmall />
									</button>
								</div>
							);
						})}
						{/* 固定 Debug 标签：不可关闭，排在终端会话之后 */}
						<div className={`ref-editor-terminal-tab ${activeTab === 'debug' ? 'is-active' : ''}`} role="presentation">
							<button
								type="button"
								role="tab"
								aria-selected={activeTab === 'debug'}
								className="ref-editor-terminal-tab-main"
								onClick={() => selectTab('debug')}
							>
								{t('app.debugPanelTab')}
							</button>
						</div>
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
								onNewTerminal={appendTerminal}
								onNewMiseTerminal={onNewMiseTerminal}
							/>
						) : null}
					</div>
					<button
						type="button"
						className="ref-editor-terminal-icon-btn"
						title={t('app.closeTerminalPanel')}
						aria-label={t('app.closeTerminalPanel')}
						onClick={closePanel}
					>
						<IconCloseSmall />
					</button>
				</div>
				<div className="ref-editor-terminal-stack">
					{sessions.map((session) => (
						<div
							key={session.id}
							className={`ref-editor-terminal-pane ${
								activeTab === 'terminal' && session.id === activeSessionId ? 'is-active' : ''
							}`}
						>
							<PtyTerminalView
								sessionId={session.id}
								active={activeTab === 'terminal' && session.id === activeSessionId}
								compactChrome
								onSessionExit={() => onSessionExit(session.id)}
							/>
						</div>
					))}
					{/* Debug 内容：仅在 Debug 标签激活时挂载 */}
					{activeTab === 'debug' ? (
						<div className="ref-editor-terminal-pane is-active">
							<DebugDockPanel threadId={threadId ?? ''} />
						</div>
					) : null}
				</div>
			</div>
		</>
	);
});
