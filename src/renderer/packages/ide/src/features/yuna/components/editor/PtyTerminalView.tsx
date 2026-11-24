import '@xterm/xterm/css/xterm.css';
import { useCallback, useContext, useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { ComposerActionsContext } from '../shell/ComposerActionsContext';
import { PtyTerminalContextMenu } from './PtyTerminalContextMenu';
import { PtyTerminalPasteConfirm } from './PtyTerminalPasteConfirm';
import { usePtyTerminalEnvironment } from './hooks/usePtyTerminalEnvironment';
import { usePtyTerminalPasteConfirm } from './hooks/usePtyTerminalPasteConfirm';
import { usePtyTerminalContextMenu } from './hooks/usePtyTerminalContextMenu';
import { usePtyTerminalEngine } from './hooks/usePtyTerminalEngine';
import { usePtyTerminalImageAddon } from './hooks/usePtyTerminalImageAddon';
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
	// 会话订阅/回放错误信息（null = 正常）：落 UI 覆盖层替代静默黑屏
	const [sessionError, setSessionError] = useState<string | null>(null);
	// 引擎：xterm 装配 / 会话 / 快捷键 / 输入事件
	const {
		containerRef,
		termRef,
		searchAddonRef,
		openSearchFromSelectionRef,
		getSelectionSnapshotRef,
		getCommandSnapshotRef,
	} = usePtyTerminalEngine({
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
		// 订阅/回放失败：错误落 UI（历史为静默黑屏，生产不可诊断）
		onSubscribeError: setSessionError,
	});
	// 图片附件 addon：带存储上限，随终端实例销毁释放
	usePtyTerminalImageAddon({ termRef, sessionId });
	// 搜索：搜索栏状态 / 焦点 / 上下匹配
	const { searchUi, setSearchUi, findInputRef, closeFind, onFindNext, onFindPrevious } = usePtyTerminalSearch({
		termRef,
		searchAddonRef,
		openSearchFromSelectionRef,
		active,
	});
	// 输入区动作：终端选区「添加到对话」由 App 经 ComposerActionsContext 注入（未提供时不展示入口）
	const composerActions = useContext(ComposerActionsContext);
	const insertTerminalSnapshot = composerActions?.insertTerminalSnapshot;
	// 当前是否存在选中内容（选区变化时刷新，驱动「添加到对话」入口显隐）
	const [hasTermSelection, setHasTermSelection] = useState(false);

	// 会话切换时清空上一会话的错误态（错误只属于产生它的会话）
	useEffect(() => {
		setSessionError(null);
	}, [sessionId]);

	// 选区变化订阅：终端挂载后跟踪 hasSelection（点击「添加到对话」前必须仍有选区）
	useEffect(() => {
		const term = termRef.current;
		if (!term) {
			return undefined;
		}
		const sub = term.onSelectionChange(() => {
			setHasTermSelection(term.hasSelection());
		});
		setHasTermSelection(term.hasSelection());
		return () => sub.dispose();
	}, [termRef, sessionId]);

	// 选区「添加到对话」：点击瞬间取快照落盘并插入引用（浮层按钮与右键菜单共用）
	const handleTerminalAddToChat = useCallback(() => {
		const snapshot = getSelectionSnapshotRef.current();
		closeContextMenu();
		if (snapshot && insertTerminalSnapshot) {
			void insertTerminalSnapshot(snapshot);
		}
	}, [getSelectionSnapshotRef, closeContextMenu, insertTerminalSnapshot]);

	// 命令级「添加整条命令到对话」：整条命令的完整输出（含退出码）作为快照插入
	const handleTerminalAddCommandToChat = useCallback(() => {
		// info -1 = 最新一条已完成命令；仅在有命令可挂时关闭菜单并插入
		const snapshot = getCommandSnapshotRef.current(-1);
		closeContextMenu();
		if (snapshot && insertTerminalSnapshot) {
			void insertTerminalSnapshot(snapshot);
		}
	}, [getCommandSnapshotRef, closeContextMenu, insertTerminalSnapshot]);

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
				{/* 会话错误覆盖层：订阅/回放失败时替代静默黑屏（保留终端 DOM 便于诊断） */}
				{sessionError ? (
					<div className="pty-term-session-error" role="alert">
						<div className="pty-term-session-error-title">{t('app.editorTerminalSessionErrorTitle')}</div>
						<pre className="pty-term-session-error-detail">{sessionError}</pre>
						<div className="pty-term-session-error-hint">{t('app.editorTerminalSessionErrorHint')}</div>
					</div>
				) : null}
				{/* 选区「添加到对话」入口：有选中内容且已接线时展示（右下角浮层） */}
				{active && hasTermSelection && insertTerminalSnapshot ? (
					<button type="button" className="pty-term-add-to-chat" onClick={handleTerminalAddToChat}>
						{t('app.addTerminalSelectionToChat')}
					</button>
				) : null}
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
						showAddToChat={!!insertTerminalSnapshot}
						// info 命令级入口：仅当已接线且存在可挂的已完成命令时展示
						hasLatestCommand={!!insertTerminalSnapshot && getCommandSnapshotRef.current(-1) != null}
						onCopy={onContextMenuCopy}
						onPaste={onContextMenuPaste}
						onSelectAll={onContextMenuSelectAll}
						onAddToChat={handleTerminalAddToChat}
						onAddCommandToChat={handleTerminalAddCommandToChat}
						onClose={closeContextMenu}
					/>
				) : null}
			</div>
		</div>
	);
}
