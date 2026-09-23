import '@xterm/xterm/css/xterm.css';
import { useI18n } from '../../i18n';
import { PtyTerminalContextMenu } from './PtyTerminalContextMenu';
import { PtyTerminalPasteConfirm } from './PtyTerminalPasteConfirm';
import { usePtyTerminalEnvironment } from './hooks/usePtyTerminalEnvironment';
import { usePtyTerminalPasteConfirm } from './hooks/usePtyTerminalPasteConfirm';
import { usePtyTerminalContextMenu } from './hooks/usePtyTerminalContextMenu';
import { usePtyTerminalEngine } from './hooks/usePtyTerminalEngine';
import { usePtyTerminalSearch } from './hooks/usePtyTerminalSearch';

export type PtyTerminalViewProps = {
	sessionId: string;
	/** 多标签时仅当前标签参与 fit / pty resize */
	active: boolean;
	compactChrome?: boolean;
	/** shell 退出时（pty 已由主进程关闭） */
	onSessionExit?: () => void;
};

/**
 * 与主进程 node-pty 会话绑定的 xterm；输入直接进伪终端（VS Code 式交互 shell）。
 * 快捷键由 terminalSettings.hotkeys 配置。
 */
export function PtyTerminalView({ sessionId, active, compactChrome, onSessionExit }: PtyTerminalViewProps) {
	const { t } = useI18n();
	// 环境：终端设置与主题色（含订阅 / MutationObserver）
	const { settings, settingsRef, themeColors, themeRef } = usePtyTerminalEnvironment();
	// 粘贴确认：多行粘贴驻留确认卡状态与决策回传
	const { pasteConfirmPreview, confirmMultilinePasteRef, resolvePasteConfirm, cancelPendingPasteConfirm } =
		usePtyTerminalPasteConfirm();
	// 右键菜单：打开 / 关闭 / 菜单操作与运行时控制桥接
	const {
		contextMenu,
		openContextMenu,
		closeContextMenu,
		controlsRef,
		onContextMenuCopy,
		onContextMenuPaste,
		onContextMenuSelectAll,
	} = usePtyTerminalContextMenu({ active });
	// 引擎：xterm 装配 / 会话 / 快捷键 / 输入事件
	const { containerRef, termRef, searchAddonRef, openSearchFromSelectionRef } = usePtyTerminalEngine({
		sessionId,
		active,
		onSessionExit,
		t,
		settings,
		settingsRef,
		themeColors,
		themeRef,
		controlsRef,
		openContextMenu,
		closeContextMenu,
		confirmMultilinePasteRef,
		cancelPendingPasteConfirm,
	});
	// 搜索：搜索栏状态 / 焦点 / 上下匹配
	const { searchUi, setSearchUi, findInputRef, closeFind, onFindNext, onFindPrevious } = usePtyTerminalSearch({
		termRef,
		searchAddonRef,
		openSearchFromSelectionRef,
		active,
	});

	return (
		<div className={`pty-term-root${compactChrome ? ' pty-term-root--embedded' : ''}`}>
			<div className="ref-uterm-tab-term-wrap">
				{searchUi.open && active ? (
					<div className="ref-uterm-findbar" role="search">
						<input
							ref={findInputRef}
							className="ref-uterm-findbar-input"
							type="search"
							value={searchUi.query}
							placeholder={t('app.universalTerminalFind.placeholder')}
							aria-label={t('app.universalTerminalFind.placeholder')}
							onChange={(event) => setSearchUi((prev) => ({ ...prev, query: event.target.value }))}
							onKeyDown={(event) => {
								if (event.key === 'Enter') {
									event.preventDefault();
									if (event.shiftKey) {
										onFindPrevious();
									} else {
										onFindNext();
									}
								}
								if (event.key === 'Escape') {
									event.preventDefault();
									closeFind();
								}
							}}
						/>
						<button type="button" className="ref-uterm-findbar-btn" onClick={onFindPrevious}>
							{t('app.universalTerminalFind.prev')}
						</button>
						<button type="button" className="ref-uterm-findbar-btn" onClick={onFindNext}>
							{t('app.universalTerminalFind.next')}
						</button>
						<button type="button" className="ref-uterm-findbar-btn ref-uterm-findbar-btn--close" onClick={closeFind}>
							{t('app.universalTerminalFind.close')}
						</button>
					</div>
				) : null}
				<div ref={containerRef} className="xterm-viewport" />
				{/* 多行粘贴驻留确认卡（替代阻塞式 window.confirm） */}
				{pasteConfirmPreview != null ? (
					<PtyTerminalPasteConfirm t={t} preview={pasteConfirmPreview} onResolve={resolvePasteConfirm} />
				) : null}
				{/* 终端内右键菜单（rightClickAction === 'menu' 时打开） */}
				{contextMenu ? (
					<PtyTerminalContextMenu
						t={t}
						menu={contextMenu}
						hasSelection={controlsRef.current?.hasSelection() ?? false}
						onCopy={onContextMenuCopy}
						onPaste={onContextMenuPaste}
						onSelectAll={onContextMenuSelectAll}
						onClose={closeContextMenu}
					/>
				) : null}
			</div>
		</div>
	);
}
