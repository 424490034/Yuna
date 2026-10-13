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
import { createTerminalCommandDetection } from '../pty/commandDetection/commandDetection';
import { attachShellIntegrationOsc } from '../pty/commandDetection/shellIntegrationOsc';
import { takeShellIntegrationNonce } from '../pty/shellIntegrationNonceRegistry';
import type { TerminalSelectionSnapshot } from '../../../utils/terminalSnapshot';
import { buildCommandSnapshot } from '../../../utils/terminalSnapshot';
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
	/** 会话订阅/回放失败回调（错误信息由视图层落 UI） */
	onSubscribeError?: (message: string) => void;
}): {
	containerRef: MutableRefObject<HTMLDivElement | null>;
	termRef: MutableRefObject<XTerm | null>;
	searchAddonRef: MutableRefObject<SearchAddon | null>;
	openSearchFromSelectionRef: MutableRefObject<(term: XTerm) => void>;
	/** 组装当前终端选区快照（命令行 + 目录 + 选中输出）；无选区返回 null */
	getSelectionSnapshotRef: MutableRefObject<() => TerminalSelectionSnapshot | null>;
	/** 组装指定序号命令的全量快照（完整输出，含退出码）；命令不存在返回 null */
	getCommandSnapshotRef: MutableRefObject<(index: number) => TerminalSelectionSnapshot | null>;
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
		onSubscribeError,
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
	// 订阅失败回调最新引用：主 effect 闭包读取（回调不进依赖，避免重装配）
	const onSubscribeErrorRef = useRef(onSubscribeError);
	// t 函数快照：主 effect 只依赖 sessionId，避免语言切换触发终端重建
	const tRef = useRef(t);
	// 搜索打开回调桥接：由搜索 hook 注入，避免 hooks 循环依赖
	const openSearchFromSelectionRef = useRef<(term: XTerm) => void>(() => {});
	// 终端选区快照桥接：主 effect 内装配命令检测后回填（终端未挂载时返回 null）
	const getSelectionSnapshotRef = useRef<() => TerminalSelectionSnapshot | null>(() => null);
	// 命令级全量快照桥接：按序号取已完成命令的完整输出（终端未挂载或命令不存在时返回 null）
	const getCommandSnapshotRef = useRef<(index: number) => TerminalSelectionSnapshot | null>(() => null);
	// 渲染时同步激活 / 退出回调 / t 的最新引用
	activeRef.current = active;
	onExitRef.current = onSessionExit;
	onSubscribeErrorRef.current = onSubscribeError;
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
			onSubscribeError: (message) => onSubscribeErrorRef.current?.(message),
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

		// 命令检测能力（每个终端实例一份）：驱动命令生命周期并供选区快照取命令行
		const commandDetection = createTerminalCommandDetection(term, { getCwd: () => cwdRef.current });
		// shell integration：nonce 已随会话创建下发；挂载 OSC 适配器（上游 ShellIntegrationAddon 1:1 路由）
		const nonce = takeShellIntegrationNonce(sessionId);
		let oscDispose: (() => void) | null = null;
		if (nonce) {
			// info 渲染层平台标识：供 OSC cwd 盘符大写等平台相关处理（渲染层无 Node 全局 process）
			const rendererPlatform = document.documentElement.getAttribute('data-platform') ?? 'unknown';
			// info 首条 633/133 序列到达即切通道（卸载本地驱动的提示符识别与回车处理）
			let sequenceSeen = false;
			const markSequenceSeen = (): void => {
				if (!sequenceSeen) {
					sequenceSeen = true;
					commandDetection.enterShellIntegrationMode();
				}
			};
			oscDispose = attachShellIntegrationOsc(term, {
				promptStart: () => {
					markSequenceSeen();
					commandDetection.promptStart();
				},
				commandStart: (opts?: { ignoreCommandLine?: boolean }) => {
					markSequenceSeen();
					commandDetection.commandStart(opts);
				},
				commandExecuted: () => {
					markSequenceSeen();
					commandDetection.commandExecuted();
				},
				commandFinished: (code) => {
					markSequenceSeen();
					commandDetection.commandFinished(code);
				},
				commandLine: (cmd, trusted) => {
					markSequenceSeen();
					commandDetection.setCommandLine(cmd, trusted);
				},
				continuationStart: () => commandDetection.continuationStart(),
				continuationEnd: () => commandDetection.continuationEnd(),
				rightPromptStart: () => commandDetection.rightPromptStart(),
				rightPromptEnd: () => commandDetection.rightPromptEnd(),
				setCwd: (cwd, trusted) => {
					markSequenceSeen();
					// info 可信 cwd 才更新（上游 nonce 信任链；不可信来源不覆盖）
					if (trusted) {
						// info cwdRef 同步：会话 cwd 刷新以 OSC 可信序列为准（比启发式更快更准）
						cwdRef.current = cwd;
						commandDetection.setCwd(cwd);
					}
				},
				continuationPrompt: (v) => commandDetection.setContinuationPrompt(v),
				promptType: (_v) => {
					// info 提示符类型登记（上游 PromptTypeDetectionCapability）；当前无消费方，仅保留事件链
				},
				promptTerminator: (v, lastLine) => {
					markSequenceSeen();
					commandDetection.setPromptTerminator(v, lastLine);
				},
				hasRichCommandDetection: (v) => {
					markSequenceSeen();
					commandDetection.setHasRichCommandDetection(v);
				},
				isWindowsPty: (v) => {
					markSequenceSeen();
					commandDetection.setIsWindowsPty(v);
				},
				task: () => commandDetection.setIsCommandStorageDisabled(),
				envJson: () => {},
				envSingleStart: () => {},
				envSingleDelete: () => {},
				envSingleEntry: () => {},
				envSingleEnd: () => {},
				addMark: () => {},
			}, nonce, rendererPlatform).dispose;
		}
		// 选区快照桥接：点击「添加到对话」瞬间冻结选中输出，并按选区起始行回溯所属命令
		getSelectionSnapshotRef.current = () => {
			if (!term.hasSelection()) {
				return null;
			}
			const output = term.getSelection();
			if (output.length === 0) {
				return null;
			}
			// info 选区坐标 y 已是缓冲区绝对行（xterm 内部含回滚偏移），不再叠加 baseY；
			// info 无选区坐标时回落到当前光标行（视口相对），此时才需叠加回滚偏移
			const posFn = (
				term as unknown as {
					getSelectionPosition?: () => { start: { x: number; y: number }; end: { x: number; y: number } } | undefined;
				}
			).getSelectionPosition;
			const pos = posFn ? posFn.call(term) : undefined;
			const baseY = term.buffer.active.baseY;
			const startLine = pos
				? Math.min(pos.start.y, pos.end.y)
				: baseY + term.buffer.active.cursorY;
			// info 完整命令对象携带 OSC 633;D 上报的退出码（启发式路径无来源，为 undefined 时头部不写）
			const cmd = commandDetection.getCommandForLine(startLine);
			const command = cmd?.command ?? commandDetection.getSnapshotForLine(startLine)?.command ?? '';
			return {
				command,
				cwd: cwdRef.current,
				...(typeof cmd?.exitCode === 'number' ? { exitCode: cmd.exitCode } : {}),
				output,
				// info 行数按有效行计（末尾换行不计入，避免 chip 多显示一行）
				lineCount: output.replace(/\n+$/, '').split('\n').length,
			};
		};

		// 命令级全量快照桥接：按序号取已完成命令，输出按命令起止标记从缓冲区裁剪
		getCommandSnapshotRef.current = (index: number) => {
			const cmd = commandDetection.getCommandByIndex(index);
			if (!cmd) {
				return null;
			}
			const cwd = cmd.cwd ?? cwdRef.current;
			const exitCode = typeof cmd.exitCode === 'number' ? cmd.exitCode : undefined;
			// info 输出优先取命令标记间的缓冲区全量；启发式路径 getOutput 为空时回落选区外兜底（空串仍可挂附件）
			const output = cmd.getOutput() ?? '';
			const snapshot = buildCommandSnapshot({ command: cmd.command, cwd, exitCode, output });
			return snapshot;
		};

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
			oscDispose?.();
			commandDetection.dispose();
			getSelectionSnapshotRef.current = () => null;
			getCommandSnapshotRef.current = () => null;
			instance.dispose();
			termRef.current = null;
			fitRef.current = null;
		};
	}, [cancelPendingPasteConfirm, closeContextMenu, confirmMultilinePasteRef, controlsRef, openContextMenu, sessionId, settingsRef, themeRef]);

	// 设置 / 主题热更新与激活标签尺寸自适应（独立 hook，保持主 effect 专注装配）
	usePtyTerminalViewSync({ termRef, fitRef, zoomLevelRef, settings, themeColors, active, sessionId });

	return { containerRef, termRef, searchAddonRef, openSearchFromSelectionRef, getSelectionSnapshotRef, getCommandSnapshotRef };
}
