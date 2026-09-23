import { useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { Terminal as XTerm } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import type { SearchAddon } from '@xterm/addon-search';
import { createTerminalInstance, type TerminalRenderTheme } from '../../terminalShared/terminalXtermFactory';
import { openTerminalLinkInBuiltinBrowser } from '../../terminalShared/openTerminalLink';
import type { TFunction } from '../../../i18n';
import { showTerminalCopiedNotice } from '../terminalShared/terminalNoticeToast';
import type { TerminalAppSettings } from '../terminalShared/terminalSettings';
import {
	createPtyTerminalClipboard,
	wirePtyTerminalInput,
	type PtyTerminalControls,
} from '../pty/ptyTerminalInputWiring';
import { wirePtyTerminalSession, type PtyTerminalSessionShell } from '../pty/ptyTerminalSessionWiring';
import { wirePtyTerminalHotkeys } from '../pty/ptyTerminalHotkeyWiring';
import { createPtyTerminalResize } from '../pty/ptyTerminalResize';
import { usePtyTerminalViewSync } from './usePtyTerminalViewSync';

// 引擎 hook：持有终端运行时全部引用与生命周期 effect
export function usePtyTerminalEngine(deps: {
	sessionId: string;
	active: boolean;
	onSessionExit?: () => void;
	t: TFunction;
	settings: TerminalAppSettings;
	settingsRef: MutableRefObject<TerminalAppSettings>;
	themeColors: TerminalRenderTheme;
	themeRef: MutableRefObject<TerminalRenderTheme>;
	controlsRef: MutableRefObject<PtyTerminalControls | null>;
	openContextMenu: (x: number, y: number) => void;
	closeContextMenu: () => void;
	confirmMultilinePasteRef: MutableRefObject<(preview: string) => Promise<boolean>>;
	cancelPendingPasteConfirm: () => void;
}): {
	containerRef: MutableRefObject<HTMLDivElement | null>;
	termRef: MutableRefObject<XTerm | null>;
	searchAddonRef: MutableRefObject<SearchAddon | null>;
	openSearchFromSelectionRef: MutableRefObject<(term: XTerm) => void>;
} {
	const {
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
	} = deps;

	// 终端容器引用：xterm 挂载点
	const containerRef = useRef<HTMLDivElement | null>(null);
	// xterm 实例引用：供热更新 / 搜索 / 卸载清理使用
	const termRef = useRef<XTerm | null>(null);
	// fit addon 引用：resize / 激活时自适应
	const fitRef = useRef<FitAddon | null>(null);
	// 搜索 addon 引用：由渲染层工厂装配后记录
	const searchAddonRef = useRef<SearchAddon | null>(null);
	// 当前会话真实工作目录（快捷键如 cd 类操作依赖）
	const cwdRef = useRef('');
	// cwd 刷新防抖定时器句柄
	const cwdRefreshTimerRef = useRef<number | null>(null);
	// 缩放级别：设置变更时重置，快捷键 ± 缩放
	const zoomLevelRef = useRef(0);
	// 激活状态最新引用：主 effect 闭包读取
	const activeRef = useRef(active);
	// 会话退出回调最新引用
	const onExitRef = useRef(onSessionExit);
	// t 函数快照：主 effect 只依赖 sessionId，避免语言切换触发终端重建
	const tRef = useRef(t);
	// 搜索打开回调桥接：由搜索 hook 注入，避免 hooks 循环依赖
	const openSearchFromSelectionRef = useRef<(term: XTerm) => void>(() => {});
	// 渲染时同步激活 / 退出回调 / t 的最新引用
	activeRef.current = active;
	onExitRef.current = onSessionExit;
	tRef.current = t;

	useEffect(() => {
		const shell = window.yunaShell;
		const el = containerRef.current;
		if (!shell?.subscribeTerminalSessionData || !el) {
			return;
		}
		// 统一渲染层装配（与全能终端共用终端渲染工厂）：补齐 WebGL/Unicode11/WebLinks/Progress
		const instance = createTerminalInstance({
			container: el,
			settings: settingsRef.current,
			theme: themeRef.current,
			// 链接点击在 yuna 内置浏览器打开，失败回退外部窗口
			openLink: (uri) => {
				void openTerminalLinkInBuiltinBrowser(uri);
			},
		});
		const term = instance.term;
		const fit = instance.fit;
		termRef.current = term;
		fitRef.current = fit;

		// 多行粘贴确认：经 LatestRef 调用组件侧驻留确认卡（替代阻塞式 window.confirm）
		const confirmMultilinePaste = (preview: string) => confirmMultilinePasteRef.current(preview.slice(0, 1000));

		// 剪贴板能力装配（粘贴 / 复制 / 全选）
		const clipboard = createPtyTerminalClipboard({
			term,
			shell,
			getSettings: () => settingsRef.current,
			confirmMultilinePaste,
		});
		const { pasteText, pasteFromClipboard, copySelection, selectAll, hasSelection } = clipboard;

		// 运行时控制桥接：供右键菜单复用复制 / 粘贴 / 全选能力
		controlsRef.current = { copySelection, pasteFromClipboard, selectAll, hasSelection };

		// 尺寸能力装配（自适应重排 / 缩放字号）
		const { propagateResize, applyZoomFontSize } = createPtyTerminalResize({
			term,
			shell,
			sessionId,
			activeRef,
			fitRef,
			containerRef,
			settingsRef,
			zoomLevelRef,
		});

		// 搜索 addon 由渲染层工厂统一装配，此处仅取引用（避免重复加载）
		const searchAddon = instance.searchAddon;
		searchAddonRef.current = searchAddon;

		// 快捷键路由装配
		const disposeHotkeys = wirePtyTerminalHotkeys({
			term,
			shell,
			sessionId,
			searchAddon,
			getSettings: () => settingsRef.current,
			copySelection,
			pasteFromClipboard,
			zoomLevelRef,
			applyZoomFontSize,
			getCwd: () => cwdRef.current,
			showCopiedNotice: () => showTerminalCopiedNotice(tRef.current('app.universalTerminalToast.copied')),
			openSearch: (searchTerm) => openSearchFromSelectionRef.current(searchTerm),
		});

		// 会话装配（历史回放 / 数据与退出订阅 / 输入写回 / cwd 刷新）
		const sessionWiring = wirePtyTerminalSession({
			shell: shell as PtyTerminalSessionShell,
			sessionId,
			term,
			cwdRef,
			cwdRefreshTimerRef,
			onExit: () => onExitRef.current?.(),
		});

		// 输入事件装配（右键 / 中键 / 粘贴捕获 / 复制即选 / 响铃）
		const disposeInput = wirePtyTerminalInput({
			el,
			term,
			shell,
			getSettings: () => settingsRef.current,
			confirmMultilinePaste,
			openContextMenu,
			pasteText,
			pasteFromClipboard,
		});

		// 容器尺寸变化自适应
		const ro = new ResizeObserver(() => {
			propagateResize();
		});
		ro.observe(el);

		// 卸载时按既有顺序逐级释放（快捷键 → 观察器 → 数据 → 输入 → 桥接 → 会话 → 实例）
		return () => {
			disposeHotkeys();
			searchAddonRef.current = null;
			ro.disconnect();
			sessionWiring.disposeData();
			disposeInput();
			controlsRef.current = null;
			cancelPendingPasteConfirm();
			closeContextMenu();
			sessionWiring.disposeSession();
			instance.dispose();
			termRef.current = null;
			fitRef.current = null;
		};
	}, [cancelPendingPasteConfirm, closeContextMenu, confirmMultilinePasteRef, controlsRef, openContextMenu, sessionId, settingsRef, themeRef]);

	// 设置 / 主题热更新与激活标签尺寸自适应（独立 hook，保持主 effect 专注装配）
	usePtyTerminalViewSync({ termRef, fitRef, zoomLevelRef, settings, themeColors, active, sessionId });

	return { containerRef, termRef, searchAddonRef, openSearchFromSelectionRef };
}
