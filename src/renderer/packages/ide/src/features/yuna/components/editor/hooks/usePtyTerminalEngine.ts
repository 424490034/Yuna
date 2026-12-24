import { useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { Terminal as XTerm } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import type { SearchAddon } from '@xterm/addon-search';
import { createTerminalInstance, type TerminalRenderTheme } from '../../../../../../../agent-chat/src/components/terminalShared/terminalXtermFactory';
import { openTerminalLinkInBuiltinBrowser } from '../../terminalShared/openTerminalLink';
import type { TFunction } from '../../../../../../../agent-chat/src/i18n';
import { showTerminalCopiedNotice } from '../terminalShared/terminalNoticeToast';
import type { TerminalAppSettings } from '../../../../../../../agent-chat/src/components/editor/terminalShared/terminalSettings';
import {
	createPtyTerminalClipboard,
	createPtyTerminalRunSelectedText,
	wirePtyTerminalInput,
	type PtyTerminalControls,
} from '../pty/ptyTerminalInputWiring';
import { wirePtyTerminalSession, type PtyTerminalSessionShell } from '../pty/ptyTerminalSessionWiring';
import { wirePtyTerminalHotkeys } from '../pty/ptyTerminalHotkeyWiring';
import { createPtyTerminalResize } from '../pty/ptyTerminalResize';
import { createTerminalCommandDetection, type TerminalCommandDetection } from '../pty/commandDetection/commandDetection';
import { attachShellIntegrationOsc } from '../pty/commandDetection/shellIntegrationOsc';
import { PromptInputState } from '../pty/commandDetection/promptInputTypes';
import { takeShellIntegrationNonce } from '../../../../../../../agent-chat/src/components/editor/pty/shellIntegrationNonceRegistry';
import { wirePtyTerminalDrop } from '../pty/ptyTerminalDropWiring';
import {
	attachPtyTerminalPathLinkProvider,
	toFileUri,
	type PtyTerminalLinkTarget,
} from '../pty/ptyTerminalLinkProviders';
import {
	deriveRecentDirectories,
	type PtyTerminalRunRecentBridge,
} from '../pty/ptyTerminalRunRecent';
import { createRestartedSession, type PtyTerminalSessionRestartResult } from '../pty/ptyTerminalSessionRestart';
import type { TerminalSelectionSnapshot } from '../../../../../../../agent-chat/src/utils/terminalSnapshot';
import { buildCommandSnapshot } from '../../../../../../../agent-chat/src/utils/terminalSnapshot';
import { usePtyTerminalViewSync } from './usePtyTerminalViewSync';

/** 会话序列化入参（与 terminalXtermFactory 对应；startMarker/endMarker 行区间裁剪） */
export type PtyTerminalSerializeOptions = {
	startMarker?: { line: number } | undefined;
	endMarker?: { line: number } | undefined;
	skipLastLine?: boolean;
};

/** 重启会话结果（复用重启模块的结果类型） */
export type PtyTerminalRestartResult = PtyTerminalSessionRestartResult;

// 引擎 hook：持有终端运行时全部引用与生命周期 effect
// 装配拆分（xterm 实例常驻、pty 进程可重启重附着）：
// - 装配 effect（A）：xterm/addon/命令检测/输入与拖放，仅随组件挂载执行一次；
// - 会话 effect（B）：会话订阅/快捷键/尺寸/shell integration，按「绑定会话 id」重绑。
// 重启会话 = 创建新 pty 会话 + 切换绑定 id，xterm 与命令检测保持不变（scrollback 保留）。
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
	/** 会话重启完成（oldId → newId，新会话已绑定；宿主面板据此换绑 pane 树并回收旧 pty） */
	onSessionReplaced?: (oldSessionId: string, newSessionId: string) => void;
	/** 终端本地文件链接打开（宿主接编辑器打开；未接线时回落内置浏览器 file:// 打开） */
	onTerminalOpenPath?: (target: PtyTerminalLinkTarget) => void;
	/** 终端本地路径存在性校验（宿主注入 fs 能力；未注入时按形状门槛过滤裸词误报） */
	validateTerminalPath?: (path: string) => Promise<boolean | null>;
}): {
	containerRef: MutableRefObject<HTMLDivElement | null>;
	termRef: MutableRefObject<XTerm | null>;
	searchAddonRef: MutableRefObject<SearchAddon | null>;
	openSearchFromSelectionRef: MutableRefObject<(term: XTerm) => void>;
	/** 组装当前终端选区快照（命令行 + 目录 + 选中输出）；无选区返回 null */
	getSelectionSnapshotRef: MutableRefObject<() => TerminalSelectionSnapshot | null>;
	/** 组装指定序号命令的全量快照（完整输出，含退出码）；命令不存在返回 null */
	getCommandSnapshotRef: MutableRefObject<(index: number) => TerminalSelectionSnapshot | null>;
	/** 当前绑定的 pty 会话 id（重启后切换为新会话；常态等于 prop sessionId） */
	boundSessionId: string;
	/** 「运行最近命令」能力桥（命令历史 / 会话写入 / 提示符输入态） */
	runRecentBridgeRef: MutableRefObject<PtyTerminalRunRecentBridge | null>;
	/** 「运行最近命令/最近目录」打开回调引用（视图层回填，快捷键分发消费） */
	runRecentOpenRef: MutableRefObject<((type: 'command' | 'cwd') => void) | null>;
	/** 重启会话：保留 xterm 内容，创建新 pty 会话并重新订阅（重启后重新附着进程） */
	restartSessionRef: MutableRefObject<() => Promise<PtyTerminalRestartResult>>;
	/** 终端内容序列化（导出/诊断/重启重放备用） */
	serializeRef: MutableRefObject<(opts?: PtyTerminalSerializeOptions) => string>;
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
		onSessionReplaced,
		onTerminalOpenPath,
		validateTerminalPath,
	} = deps;

	// 终端容器引用：xterm 挂载点
	const containerRef = useRef<HTMLDivElement | null>(null);
	// xterm 实例引用：供热更新 / 搜索 / 卸载清理使用
	const termRef = useRef<XTerm | null>(null);
	// fit addon 引用：resize / 激活时自适应
	const fitRef = useRef<FitAddon | null>(null);
	// 搜索 addon 引用：由渲染层工厂装配后记录
	const searchAddonRef = useRef<SearchAddon | null>(null);
	// 剪贴板能力引用：会话 effect（快捷键）复用
	const clipboardRef = useRef<{
		copySelection(): Promise<boolean>;
		pasteFromClipboard(): Promise<boolean>;
	} | null>(null);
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
	// 会话重启完成回调最新引用（宿主面板换绑 pane 树 + 回收旧 pty）
	const onSessionReplacedRef = useRef(onSessionReplaced);
	// 订阅失败回调最新引用：主 effect 闭包读取（回调不进依赖，避免重装配）
	const onSubscribeErrorRef = useRef(onSubscribeError);
	// 本地文件链接打开回调最新引用（宿主接编辑器打开；LatestRef 避免接线变化重装配）
	const onTerminalOpenPathRef = useRef<((target: PtyTerminalLinkTarget) => void) | undefined>(undefined);
	// 本地路径存在性校验最新引用（宿主注入 fs 能力；LatestRef 避免接线变化重装配）
	const validateTerminalPathRef = useRef<((path: string) => Promise<boolean | null>) | undefined>(undefined);
	// t 函数快照：会话 effect 只依赖绑定会话 id，避免语言切换触发重绑
	const tRef = useRef(t);
	// 搜索打开回调桥接：由搜索 hook 注入，避免 hooks 循环依赖
	const openSearchFromSelectionRef = useRef<(term: XTerm) => void>(() => {});
	// 终端选区快照桥接：主 effect 内装配命令检测后回填（终端未挂载时返回 null）
	const getSelectionSnapshotRef = useRef<() => TerminalSelectionSnapshot | null>(() => null);
	// 命令级全量快照桥接：按序号取已完成命令的完整输出（终端未挂载或命令不存在时返回 null）
	const getCommandSnapshotRef = useRef<(index: number) => TerminalSelectionSnapshot | null>(() => null);
	// 绑定会话 id 状态：重启会话时切换为新会话（xterm 不重建，会话 effect 重绑）
	const [boundSessionId, setBoundSessionId] = useState(sessionId);
	// 绑定会话 id 最新引用：重启等命令式调用读取
	const boundSessionIdRef = useRef(boundSessionId);
	// 命令检测能力引用：会话 effect（OSC 适配）与运行最近命令桥复用
	const commandDetectionRef = useRef<TerminalCommandDetection | null>(null);
	// 会话写入通道引用：会话 effect 按绑定会话回填；拖放 / 运行最近命令经此写会话
	const sessionWriteRef = useRef<((data: string) => Promise<unknown>) | null>(null);
	// 会话 shell 名缓存（路径引用按 shell 分流；按会话失效）
	const sessionShellRef = useRef<{ id: string; shell: string }>({ id: '', shell: '' });
	// 尺寸传播桥引用：装配 effect 的 ResizeObserver 经此调用当前会话的尺寸传播
	const propagateResizeRef = useRef<() => void>(() => {});
	// 「运行最近命令」能力桥引用：由装配 effect 回填
	const runRecentBridgeRef = useRef<PtyTerminalRunRecentBridge | null>(null);
	// 「运行最近命令/最近目录」打开回调引用：由视图层（usePtyTerminalRunRecent）回填，快捷键分发经此打开浮层
	const runRecentOpenRef = useRef<((type: 'command' | 'cwd') => void) | null>(null);
	// 「运行选中文本」能力引用：由装配 effect 回填（右键菜单与快捷键分发共用）
	const runSelectedTextRef = useRef<(() => Promise<void>) | null>(null);
	// 重启会话引用：组件/浮层经此触发
	const restartSessionRef = useRef<() => Promise<PtyTerminalRestartResult>>(async () => ({
		ok: false,
		error: 'terminal-not-ready',
	}));
	// 终端内容序列化引用：导出/诊断/重启重放备用
	const serializeRef = useRef<(opts?: PtyTerminalSerializeOptions) => string>(() => '');
	// 重启进行中标记：防并发重启
	const restartingRef = useRef(false);
	// 渲染时同步激活 / 退出回调 / t 的最新引用
	activeRef.current = active;
	onExitRef.current = onSessionExit;
	onSessionReplacedRef.current = onSessionReplaced;
	onSubscribeErrorRef.current = onSubscribeError;
	onTerminalOpenPathRef.current = onTerminalOpenPath;
	validateTerminalPathRef.current = validateTerminalPath;
	tRef.current = t;
	boundSessionIdRef.current = boundSessionId;

	// 重启会话：保留 xterm 内容，创建新 pty 会话并切换绑定 id（重启后重新附着进程）
	restartSessionRef.current = async (): Promise<PtyTerminalRestartResult> => {
		if (restartingRef.current) {
			return { ok: false, error: 'restart-in-progress' };
		}
		const shell = window.yunaShell;
		const term = termRef.current;
		const oldSessionId = boundSessionIdRef.current;
		if (!shell || !term || !oldSessionId) {
			return { ok: false, error: 'terminal-not-ready' };
		}
		restartingRef.current = true;
		try {
			const result = await createRestartedSession({
				shell,
				oldSessionId,
				fallbackCwd: () => cwdRef.current,
				getCols: () => term.cols,
				getRows: () => term.rows,
			});
			// 成功后切换绑定会话 id：会话 effect 重绑（旧会话退订、新会话重新订阅）
			if (result.ok) {
				setBoundSessionId(result.sessionId);
				// 宿主面板换绑 pane 树并回收旧 pty（重启后旧 pty 不再滞留至空闲回收）
				onSessionReplacedRef.current?.(oldSessionId, result.sessionId);
			}
			return result;
		} finally {
			restartingRef.current = false;
		}
	};

	// 外部会话切换（prop sessionId 变化）跟随重绑；重启后的内部切换不受影响
	useEffect(() => {
		setBoundSessionId(sessionId);
	}, [sessionId]);

	// 装配 effect（A）：xterm/addon/命令检测/输入/拖放，仅随组件挂载执行一次
	useEffect(() => {
		const shell = window.yunaShell;
		const el = containerRef.current;
		if (!shell?.subscribeTerminalSessionData || !el) {
			return;
		}
		// 统一渲染层装配（与全能终端共用终端渲染工厂）：补齐 WebGL/Unicode11/WebLinks/Progress/Serialize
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
		// 序列化引用：默认整个缓冲区（可见区 + scrollback），可传行区间
		serializeRef.current = (opts) => instance.serialize(opts);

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
		clipboardRef.current = { copySelection, pasteFromClipboard };

		// 运行选中文本：写通道随绑定会话切换
		const runSelectedText = createPtyTerminalRunSelectedText({
			term,
			write: async (data) => {
				const write = sessionWriteRef.current;
				if (write) {
					await write(data);
				}
			},
		});
		runSelectedTextRef.current = runSelectedText;

		// 运行时控制桥接：供右键菜单复用复制 / 粘贴 / 全选 / 清屏 / 运行选中文本 / 打开查找能力
		controlsRef.current = {
			copySelection,
			pasteFromClipboard,
			selectAll,
			hasSelection,
			clear: () => term.clear(),
			runSelectedText,
			openFind: () => openSearchFromSelectionRef.current(term),
		};

		// 搜索 addon 由渲染层工厂统一装配，此处仅取引用（避免重复加载）
		const searchAddon = instance.searchAddon;
		searchAddonRef.current = searchAddon;

		// 命令检测能力（每个终端实例一份）：驱动命令生命周期并供选区快照取命令行
		const commandDetection = createTerminalCommandDetection(term, { getCwd: () => cwdRef.current });
		commandDetectionRef.current = commandDetection;

		// 渲染层平台标识（链接正则族按平台分流，与拖放/OSC 用同一来源）
		const isWindowsPlatform = () => (document.documentElement.getAttribute('data-platform') ?? '') === 'windows';

		// 本地文件链接装配（http(s) URL 已由 WebLinksAddon
		// 处理，不重复注册）。打开/校验回调经 LatestRef 读取，宿主接线变化无需重装配；
		// 未接线打开时回落内置浏览器 file:// URI 打开。
		const disposeLinks = attachPtyTerminalPathLinkProvider(term, {
			getCwd: () => cwdRef.current,
			isWindows: isWindowsPlatform,
			onOpenPath: (target) => {
				const open = onTerminalOpenPathRef.current;
				if (open) {
					open(target);
					return;
				}
				// 宿主未接编辑器打开：file:/// URI 交内置浏览器（外链分流逻辑复用 openTerminalLinkInBuiltinBrowser）
				void openTerminalLinkInBuiltinBrowser(toFileUri(target.path, isWindowsPlatform()));
			},
			validatePath: (path) => {
				const validate = validateTerminalPathRef.current;
				return validate ? validate(path) : Promise.resolve(null);
			},
			hasValidator: () => !!validateTerminalPathRef.current,
		});

		// 「运行最近命令」能力桥：命令历史 / 提示符输入态 / 会话写入（随会话重绑更新）
		runRecentBridgeRef.current = {
			term,
			getCommands: () => commandDetectionRef.current?.commands ?? [],
			getRecentDirectories: () =>
				deriveRecentDirectories(commandDetectionRef.current?.commands ?? [], cwdRef.current),
			getExecutingCommand: () => commandDetectionRef.current?.currentCommandText(),
			getPromptInputState: () =>
				commandDetectionRef.current?.getPromptInputState() ?? PromptInputState.Unknown,
			getPromptInputValue: () => commandDetectionRef.current?.getPromptInputValue() ?? '',
			onPromptInputChange: (listener) => {
				const detection = commandDetectionRef.current;
				if (!detection) {
					return () => {};
				}
				// info xterm Event 订阅返回 IDisposable；桥契约统一为卸载函数
				const disposable = detection.onDidChangePromptInput(listener);
				return () => disposable.dispose();
			},
			write: (data) => {
				const write = sessionWriteRef.current;
				if (!write) {
					return Promise.resolve();
				}
				return write(data).then(() => undefined);
			},
			getCwd: () => cwdRef.current,
		};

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

		// 文件拖放装配（聚焦终端 + 插入带引用路径，阻止默认打开）
		const disposeDrop = wirePtyTerminalDrop({
			el,
			term,
			getSessionWrite: () => sessionWriteRef.current,
			getRendererPlatform: () => document.documentElement.getAttribute('data-platform') ?? 'unknown',
			getShell: async () => {
				const cached = sessionShellRef.current;
				if (cached.id === boundSessionIdRef.current && cached.shell) {
					return cached.shell;
				}
				try {
					const raw = (await shell.invoke('term:sessionInfo', boundSessionIdRef.current)) as
						| { ok?: boolean; session?: { shell?: string } }
						| null;
					const shellName = raw?.ok && raw.session?.shell ? raw.session.shell : '';
					if (sessionShellRef.current.id === boundSessionIdRef.current) {
						sessionShellRef.current.shell = shellName;
					}
					return shellName;
				} catch {
					return '';
				}
			},
			getPathForFile: shell.getPathForFile,
		});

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

		// 容器尺寸变化自适应（传播目标由会话 effect 按绑定会话回填）
		const ro = new ResizeObserver(() => {
			propagateResizeRef.current();
		});
		ro.observe(el);

		// 卸载时按顺序逐级释放（输入 → 拖放 → 链接 provider → 引用 → 命令检测 → 实例）；
		// 会话级订阅由会话 effect 清理（顺序在后，见下）
		return () => {
			disposeInput();
			disposeDrop();
			disposeLinks.dispose();
			searchAddonRef.current = null;
			commandDetectionRef.current = null;
			runRecentBridgeRef.current = null;
			runSelectedTextRef.current = null;
			serializeRef.current = () => '';
			clipboardRef.current = null;
			sessionWriteRef.current = null;
			controlsRef.current = null;
			cancelPendingPasteConfirm();
			closeContextMenu();
			ro.disconnect();
			commandDetection.dispose();
			getSelectionSnapshotRef.current = () => null;
			getCommandSnapshotRef.current = () => null;
			instance.dispose();
			termRef.current = null;
			fitRef.current = null;
		};
	}, [cancelPendingPasteConfirm, closeContextMenu, confirmMultilinePasteRef, controlsRef, onTerminalOpenPathRef, openContextMenu, settingsRef, themeRef, validateTerminalPathRef]);

	// 会话 effect（B）：会话订阅/回放/写入、快捷键、尺寸传播、shell integration —— 按绑定会话重绑
	useEffect(() => {
		const shell = window.yunaShell;
		const term = termRef.current;
		if (!shell || !term) {
			return;
		}
		const sessionId = boundSessionId;

		// 会话写入通道：重启重绑后随新会话更新（拖放 / 运行最近命令 / 快捷键写入共用）
		const sessionWrite = async (data: string): Promise<unknown> => shell.invoke('term:sessionWrite', sessionId, data);
		sessionWriteRef.current = sessionWrite;

		// 会话 shell 名缓存（路径引用按 shell 分流；drop / 最近目录 cd 用）
		sessionShellRef.current = { id: sessionId, shell: '' };

		// 尺寸能力装配（自适应重排 / 缩放字号；每会话一份，写入当前绑定会话）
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
		propagateResizeRef.current = propagateResize;

		// 快捷键路由装配（每会话一份：sessionWrite 绑定当前会话）
		const clipboard = clipboardRef.current;
		const searchAddon = searchAddonRef.current;
		let disposeHotkeys: (() => void) | null = null;
		if (clipboard && searchAddon) {
			disposeHotkeys = wirePtyTerminalHotkeys({
				term,
				shell,
				sessionId,
				searchAddon,
				getSettings: () => settingsRef.current,
				copySelection: clipboard.copySelection,
				pasteFromClipboard: clipboard.pasteFromClipboard,
				runSelectedText: async () => {
					await runSelectedTextRef.current?.();
				},
				runRecentOpen: (type) => runRecentOpenRef.current?.(type),
				zoomLevelRef,
				applyZoomFontSize,
				getCwd: () => cwdRef.current,
				showCopiedNotice: () => showTerminalCopiedNotice(tRef.current('app.universalTerminalToast.copied')),
				openSearch: (searchTerm) => openSearchFromSelectionRef.current(searchTerm),
			});
		}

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

		// shell integration：nonce 随会话创建下发（重启时由重启模块重新登记）；挂载 OSC 适配器
		// （上游 ShellIntegrationAddon 1:1 路由；每会话一份）
		const nonce = takeShellIntegrationNonce(sessionId);
		const commandDetection = commandDetectionRef.current;
		let oscDispose: (() => void) | null = null;
		if (nonce && commandDetection) {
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

		// 会话卸载：退订数据/退出/回放并移除输入写回；尺寸与写入通道复位（仍指向本会话时才清）
		return () => {
			if (disposeHotkeys) {
				disposeHotkeys();
			}
			if (oscDispose) {
				oscDispose();
			}
			sessionWiring.disposeData();
			sessionWiring.disposeSession();
			propagateResizeRef.current = () => {};
			if (sessionWriteRef.current === sessionWrite) {
				sessionWriteRef.current = null;
			}
		};
	}, [boundSessionId, containerRef, cwdRef, cwdRefreshTimerRef, settingsRef, zoomLevelRef, fitRef, activeRef]);

	// 设置 / 主题热更新与激活标签尺寸自适应（独立 hook，保持装配 effect 专注）
	usePtyTerminalViewSync({ termRef, fitRef, zoomLevelRef, settings, themeColors, active, sessionId: boundSessionId });

	return {
		containerRef,
		termRef,
		searchAddonRef,
		openSearchFromSelectionRef,
		getSelectionSnapshotRef,
		getCommandSnapshotRef,
		boundSessionId,
		runRecentBridgeRef,
		/** 「运行最近命令/最近目录」打开回调（由视图层回填，快捷键分发消费） */
		runRecentOpenRef,
		restartSessionRef,
		serializeRef,
	};
}
