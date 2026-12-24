import '@xterm/xterm/css/xterm.css';
import './ptyTerminalLinkHover.css';
import { useCallback, useContext, useEffect, useState } from 'react';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { ComposerActionsContext } from '../../../../../../agent-chat/src/components/shell/ComposerActionsContext';
import { PtyTerminalContextMenu } from './PtyTerminalContextMenu';
import { PtyTerminalPasteConfirm } from './PtyTerminalPasteConfirm';
import { PtyTerminalRunRecentQuickPick } from './PtyTerminalRunRecentQuickPick';
import type { PtyTerminalLinkTarget } from './pty/ptyTerminalLinkProviders';
import { usePtyTerminalEnvironment } from './hooks/usePtyTerminalEnvironment';
import { usePtyTerminalPasteConfirm } from './hooks/usePtyTerminalPasteConfirm';
import { usePtyTerminalContextMenu } from './hooks/usePtyTerminalContextMenu';
import { usePtyTerminalEngine } from './hooks/usePtyTerminalEngine';
import { usePtyTerminalImageAddon } from './hooks/usePtyTerminalImageAddon';
import { usePtyTerminalRunRecent } from './hooks/usePtyTerminalRunRecent';
import { usePtyTerminalSearch } from './hooks/usePtyTerminalSearch';
import { getTerminalInstanceMessage } from './terminalShared/terminalInstanceMessages';

export type PtyTerminalViewProps = {
	sessionId: string;
	/** 多标签时仅当前标签参与 fit / pty resize */
	active: boolean;
	compactChrome?: boolean;
	/** shell 退出时（pty 已由主进程关闭） */
	onSessionExit?: () => void;
	/** 会话标签重命名（宿主面板弹重命名弹窗；未接线时右键菜单隐藏该项） */
	onSessionRename?: (sessionId: string) => void;
	/** 终止会话（宿主面板关闭该会话；未接线时右键菜单隐藏该项） */
	onSessionKill?: (sessionId: string) => void;
	/** 拆分终端（宿主面板执行拆分；未接线时右键菜单隐藏该项） */
	onSessionSplit?: (sessionId: string) => void;
	/** 会话重启完成（oldId → newId，新会话已被视图绑定；宿主面板据此换绑 pane 树并回收旧 pty） */
	onSessionReplaced?: (oldSessionId: string, newSessionId: string) => void;
	/** 终端本地文件链接打开（宿主接编辑器打开；未接线时回落内置浏览器 file:// 打开） */
	onTerminalOpenPath?: (target: PtyTerminalLinkTarget) => void;
	/** 终端本地路径存在性校验（宿主注入 fs 能力；未注入时按形状门槛过滤裸词误报） */
	validateTerminalPath?: (path: string) => Promise<boolean | null>;
};

/**
 * 与主进程 node-pty 会话绑定的 xterm；输入直接进伪终端（交互式 shell）。
 * 快捷键由 terminalSettings.hotkeys 配置。
 * 实例级交互：查找栏三开关与 n/m 计数、运行最近命令/最近目录快速选择、
 * 文件拖放插入路径（装配在引擎/装配 hook 内）、会话重启（保留 scrollback）。
 */
export function PtyTerminalView({
	sessionId,
	active,
	compactChrome,
	onSessionExit,
	onSessionRename,
	onSessionKill,
	onSessionSplit,
	onSessionReplaced,
	onTerminalOpenPath,
	validateTerminalPath,
}: PtyTerminalViewProps) {
	const { t, locale } = useI18n();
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
		onContextMenuClear,
		onContextMenuRunSelectedText,
		onContextMenuFind,
	} = usePtyTerminalContextMenu({ active });
	// 会话订阅/回放错误信息（null = 正常）：落 UI 覆盖层替代静默黑屏
	const [sessionError, setSessionError] = useState<string | null>(null);
	// 会话失效标记：主进程透传 session-not-found 时切换「会话已失效」提示语义
	const [sessionGone, setSessionGone] = useState(false);
	// 重启请求进行中标记：请求期间禁用重启按钮，防重复触发
	const [restartBusy, setRestartBusy] = useState(false);
	// 订阅失败回调：识别会话失效错误码并落 UI（错误码由 shell 层透传）
	const handleSubscribeError = useCallback((message: string) => {
		setSessionGone(message === 'session-not-found');
		setSessionError(message);
	}, []);
	// 引擎：xterm 装配 / 会话 / 快捷键 / 输入事件；并暴露绑定会话 id、运行最近命令桥与重启能力
	const {
		containerRef,
		termRef,
		searchAddonRef,
		openSearchFromSelectionRef,
		getSelectionSnapshotRef,
		getCommandSnapshotRef,
		boundSessionId,
		runRecentBridgeRef,
		runRecentOpenRef,
		restartSessionRef,
	} = usePtyTerminalEngine({
		sessionId,
		active,
		onSessionExit,
		onSessionReplaced,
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
		onSubscribeError: handleSubscribeError,
		// 本地文件链接：宿主接编辑器打开与 fs 存在性校验（未接线时引擎内回落内置浏览器）
		onTerminalOpenPath,
		validateTerminalPath,
	});
	// 图片附件 addon：带存储上限，随终端实例销毁释放
	usePtyTerminalImageAddon({ termRef, sessionId });
	// 搜索：搜索栏状态 / 焦点 / 上下匹配 / n/m 结果计数
	const { searchUi, setSearchUi, findInputRef, result, closeFind, onFindNext, onFindPrevious } = usePtyTerminalSearch({
		termRef,
		searchAddonRef,
		openSearchFromSelectionRef,
		active,
	});
	// 运行最近命令：浮层状态、过滤、active 联动与内部快捷键入口（Ctrl+Alt+R / Ctrl+G）
	const runRecent = usePtyTerminalRunRecent({
		bridgeRef: runRecentBridgeRef,
		containerRef,
		active,
	});
	// 全局快捷键表接线：把「运行最近命令/最近目录」打开回调交给引擎（快捷键分发经此打开浮层）
	useEffect(() => {
		runRecentOpenRef.current = runRecent.open;
		return () => {
			runRecentOpenRef.current = null;
		};
	}, [runRecent.open, runRecentOpenRef]);
	// 输入区动作：终端选区「添加到对话」由 App 经 ComposerActionsContext 注入（未提供时不展示入口）
	const composerActions = useContext(ComposerActionsContext);
	const insertTerminalSnapshot = composerActions?.insertTerminalSnapshot;
	// 当前是否存在选中内容（选区变化时刷新，驱动「添加到对话」入口显隐）
	const [hasTermSelection, setHasTermSelection] = useState(false);

	// 会话切换时清空上一会话的错误态（错误只属于产生它的会话）
	useEffect(() => {
		setSessionError(null);
		setSessionGone(false);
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

	// 重启会话：保留 xterm 内容，创建新 pty 会话并重新订阅（重启后重新附着进程）
	const handleRestartSession = useCallback(async () => {
		if (restartBusy) {
			return;
		}
		setRestartBusy(true);
		try {
			const result = await restartSessionRef.current();
			// 成功：新会话重绑后清空旧错误态与失效标记；失败：错误落 UI（替代静默吞错）
			if (result.ok) {
				setSessionError(null);
				setSessionGone(false);
			} else {
				setSessionError((prev) => `${prev ? `${prev}\n` : ''}restart-failed: ${result.error}`);
			}
		} catch (err) {
			// 引擎调用被拒（如 shell/term 未就绪抛出）同样落 UI，busy 由 finally 必复位
			const message = err instanceof Error ? err.message : String(err);
			setSessionError((prev) => `${prev ? `${prev}\n` : ''}restart-failed: ${message}`);
		} finally {
			setRestartBusy(false);
		}
	}, [restartBusy, restartSessionRef]);

	// 右键菜单「重命名/终止/拆分」：交宿主面板执行（未接线时菜单项隐藏）；目标会话 = 当前绑定会话（重启后为新会话）
	const handleMenuRename = useCallback(() => {
		closeContextMenu();
		onSessionRename?.(boundSessionId);
	}, [closeContextMenu, onSessionRename, boundSessionId]);
	const handleMenuKill = useCallback(() => {
		closeContextMenu();
		onSessionKill?.(boundSessionId);
	}, [closeContextMenu, onSessionKill, boundSessionId]);
	const handleMenuSplit = useCallback(() => {
		closeContextMenu();
		onSessionSplit?.(boundSessionId);
	}, [closeContextMenu, onSessionSplit, boundSessionId]);
	// 右键菜单「重启终端」：保留 scrollback，新 pty 以旧 cwd 重建（重启后重新附着进程）
	const handleMenuRestart = useCallback(() => {
		closeContextMenu();
		void handleRestartSession();
	}, [closeContextMenu, handleRestartSession]);

	// 查找栏开关与计数文案（本组本地文案模块，键命名空间 terminalInstance.*）
	const findCaseSensitiveLabel = getTerminalInstanceMessage(locale, 'terminalInstance.find.caseSensitive');
	const findWholeWordLabel = getTerminalInstanceMessage(locale, 'terminalInstance.find.wholeWord');
	const findRegexLabel = getTerminalInstanceMessage(locale, 'terminalInstance.find.regex');
	const findNoResultsLabel = getTerminalInstanceMessage(locale, 'terminalInstance.find.noResults');
	const restartButtonLabel = getTerminalInstanceMessage(locale, 'terminalInstance.restart.button');
	// 重启进行中文案（按钮请求期反馈）
	const restartBusyLabel = getTerminalInstanceMessage(locale, 'terminalInstance.restart.restarting');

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
						{/* 结果计数（terminalFindWidget showResultCount）：无匹配显示「无结果」 */}
						{searchUi.query ? (
							<span className="ref-uterm-dropdown-item-meta" aria-live="polite">
								{result.resultCount > 0
									? `${Math.max(0, result.resultIndex + 1)}/${result.resultCount}`
									: findNoResultsLabel}
							</span>
						) : null}
						{/* 三开关（terminalFindWidget showCommonFindToggles）：激活态内联高亮 */}
						<button
							type="button"
							className="ref-uterm-findbar-btn"
							aria-pressed={searchUi.caseSensitive}
							title={findCaseSensitiveLabel}
							style={
								searchUi.caseSensitive
									? { background: 'color-mix(in srgb, var(--void-accent-cool) 22%, transparent)' }
									: undefined
							}
							onClick={() => setSearchUi((prev) => ({ ...prev, caseSensitive: !prev.caseSensitive }))}
						>
							Aa
						</button>
						<button
							type="button"
							className="ref-uterm-findbar-btn"
							aria-pressed={searchUi.wholeWord}
							title={findWholeWordLabel}
							style={
								searchUi.wholeWord
									? { background: 'color-mix(in srgb, var(--void-accent-cool) 22%, transparent)' }
									: undefined
							}
							onClick={() => setSearchUi((prev) => ({ ...prev, wholeWord: !prev.wholeWord }))}
						>
							ab
						</button>
						<button
							type="button"
							className="ref-uterm-findbar-btn"
							aria-pressed={searchUi.regex}
							title={findRegexLabel}
							style={
								searchUi.regex
									? { background: 'color-mix(in srgb, var(--void-accent-cool) 22%, transparent)' }
									: undefined
							}
							onClick={() => setSearchUi((prev) => ({ ...prev, regex: !prev.regex }))}
						>
							.*
						</button>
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
				{/* 运行最近命令 / 最近目录浮层（内部快捷键 Ctrl+Alt+R / Ctrl+G） */}
				{runRecent.runRecent && active ? (
					<PtyTerminalRunRecentQuickPick
						locale={locale}
						type={runRecent.runRecent}
						value={runRecent.value}
						filterMode={runRecent.filterMode}
						entries={runRecent.entries}
						activeIndex={runRecent.activeIndex}
						onValueChange={runRecent.setValue}
						onFilterModeToggle={runRecent.toggleFilterMode}
						onActiveIndexChange={runRecent.setActiveIndex}
						onAccept={runRecent.accept}
						onClose={runRecent.close}
					/>
				) : null}
				{/* 会话错误覆盖层：订阅/回放失败时替代静默黑屏（保留终端 DOM 便于诊断） */}
				{sessionError ? (
					<div className="pty-term-session-error" role="alert">
						<div className="pty-term-session-error-title">
							{sessionGone ? t('app.editorTerminalSessionStaleTitle') : t('app.editorTerminalSessionErrorTitle')}
						</div>
						<pre className="pty-term-session-error-detail">{sessionError}</pre>
						<div className="pty-term-session-error-hint">
							{sessionGone ? t('app.editorTerminalSessionStaleHint') : t('app.editorTerminalSessionErrorHint')}
						</div>
						{/* 重启会话入口：保留 xterm 内容，新会话以旧 cwd 重建并重新订阅 */}
						{/* 请求进行中禁用（防重复触发），恢复后可原地复活失效会话 */}
						<button
							type="button"
							className="ref-uterm-findbar-btn"
							title={restartButtonLabel}
							aria-label={restartButtonLabel}
							aria-busy={restartBusy}
							disabled={restartBusy}
							onClick={handleRestartSession}
						>
							{restartBusy ? restartBusyLabel : restartButtonLabel}
						</button>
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
						onClear={onContextMenuClear}
						onRunSelectedText={onContextMenuRunSelectedText}
						onRename={onSessionRename ? handleMenuRename : undefined}
						onKill={onSessionKill ? handleMenuKill : undefined}
						onRestart={handleMenuRestart}
						onSplit={onSessionSplit ? handleMenuSplit : undefined}
						onFind={onContextMenuFind}
						onClose={closeContextMenu}
					/>
				) : null}
			</div>
		</div>
	);
}
