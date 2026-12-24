/**
 * EditorPane：单实例编辑器内容面板（面包屑工具行 + Monaco/Diff/Markdown 预览 + LSP 桥）。
 * 从 EditorMainPanel 的文件内容分支整体迁移；按 (groupId, tabId) 存取视图态。
 */

import '../../../../../../agent-chat/src/utils/monacoSetup';
import type { editor as MonacoEditorNS } from 'monaco-editor';
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { EditorFileBreadcrumb } from './EditorFileBreadcrumb';
import { EditorSelectionToolbar } from './EditorSelectionToolbar';
import { ChatMarkdown } from '../../../../../../agent-chat/src/components/panel/ChatMarkdown';
import { Editor, DiffEditor } from '@monaco-editor/react';
import {
	editorSettingsToMonacoOptions,
	type EditorSettings,
} from '../../../../../../agent-chat/src/components/editor/EditorSettingsPanel';
import { languageFromFilePath } from '../../../../../../agent-chat/src/components/common/fileTypeIcons';
import { isMarkdownEditorPath } from '../../../../../../agent-chat/src/utils/editorMarkdownView';
import type { ComposerLineRange } from '../../../../../../agent-chat/src/utils/composerSegments';
import type { EditorInlineDiffState } from '../../../../../../agent-chat/src/hooks/useEditorTabs';
import { IconRefresh } from '../../../../../../agent-chat/src/components/common/icons';
import { VoidSelect } from '../../../../../../agent-chat/src/components/common/VoidSelect';
import type { MarkdownTabView } from '../../../../../../agent-chat/src/components/editor/EditorTabBar';
import { MediaPreviewPane } from '../../../../../../agent-chat/src/components/editor/MediaPreviewPane';
import {
	isMediaPreviewActive,
	isSvgPreviewPath,
	mediaPreviewKindFromPath,
} from '../../../../../../agent-chat/src/utils/mediaPreview';
import { takeEditorViewState, saveEditorViewState } from '../../../../../../agent-chat/src/utils/monacoModelRegistry';
import { registerMonacoLiveModel } from '../../utils/monacoLiveModelRegistry';
import { registerDiffEditorInstance, unregisterDiffEditorInstance } from './diffEditorRegistry';
import { bindEditorLayoutHealOnVisible, scheduleEditorLayoutHeal } from '../../utils/editorLayoutHeal';
import {
	applyPendingReveal,
	type PendingReveal,
} from '../../../../../../agent-chat/src/utils/pendingReveal';
import { revealWithTimeout } from '../../utils/revealWithTimeout';
import { HANDWRITTEN_LS_EDITOR_DIAGNOSTICS_ENABLED, attachCtrlClickJump, refreshDiagnostics, registerLspBridge } from '../../../../../../agent-chat/src/components/editor/lspBridge';
import { ensureLspProviders } from './lspProviders';
import { DefinitionPickerModal } from './DefinitionPickerModal';
import type { DefinitionChoice } from '../../../../../../agent-chat/src/components/editor/lspDefinitionNavigation';
import { MAIN_ROOT_KEY, type YunaFolder } from '../../../../../../agent-chat/src/utils/workspaceFolders';
import { getAcpVisibleThreadId, subscribeAcpStream } from '../../../../../../agent-chat/src/utils/acpStreamStore';
import { useBreakpointGutter } from '../../hooks/useBreakpointGutter';
import { useQuickDiffDecorations } from './useQuickDiffDecorations';
import './quickDiff.css';
import type { ModelPickerItem } from '../../../../../../agent-chat/src/components/menus/ModelPickerDropdown';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import type { BreadcrumbSymbol } from '../../utils/breadcrumbSymbols';

/** EditorPane props：EditorMainPanel 文件分支的子集 + groupId */
export type EditorPaneProps = {
	t: TFunction;
	/** 所属活动组 id（视图态存取键） */
	groupId: string;
	/** 组内活动 tab id（视图态存取键） */
	activeTabId: string | null;
	filePath: string;
	markdownPaneMode: MarkdownTabView | null;
	setMarkdownPaneMode: (mode: MarkdownTabView) => void;
	onLoadFile: () => void;
	showPlanFileEditorChrome: boolean;
	editorPlanFileIsBuilt: boolean;
	onExecutePlanFromEditor: (modelId: string) => void;
	markdownPreviewContent: string;
	activeEditorInlineDiff: EditorInlineDiffState | null;
	monacoChromeTheme: string;
	monacoOriginalDocumentPath: string;
	monacoDocumentPath: string;
	/** 缓冲初值：undefined 表示共享模型已存在，内容由模型自持不推送（避免空串清空模型） */
	editorValue?: string;
	onEditorValueChange: (value: string) => void;
	onMonacoMount: (
		editor: MonacoEditorNS.IStandaloneCodeEditor,
		monaco: typeof import('monaco-editor')
	) => void;
	onMonacoDiffMount: (
		diffEditor: MonacoEditorNS.IStandaloneDiffEditor,
		monaco: typeof import('monaco-editor')
	) => void;
	editorSettings: EditorSettings;
	modelPickerItems: ModelPickerItem[];
	editorPlanBuildModelId: string;
	setEditorPlanBuildModelId: (value: string) => void;
	awaitingReply: boolean;
	workspaceRoot: string | null;
	/** 多根 folder 列表（LSP 桥参考项目文件归属解析） */
	folders?: YunaFolder[];
	/** 当前 tab 归属 rootKey（参考项目文件诊断/LSP 查询按其归属根发起） */
	tabRootKey?: string;
	/** 当前 tab 只读意图（Git 错误虚拟文档等）：编辑器只读且不参与 LSP 诊断 */
	tabReadonly?: boolean;
	/** 当前 tab 是否有未保存修改（保存后刷新快速差异基线） */
	tabDirty?: boolean;
	/** 跨文件导航回调（import/definition 跳转）：rootKey 为跳转目标归属（参考项目文件打开其所在根） */
	onOpenFileAtLocation?: (relPath: string, line: number, rootKey?: string) => void;
	/** 侧边组打开回调（面包屑 Alt+点击；缺省由面包屑降级为主区打开） */
	onOpenFileAside?: (relPath: string, line: number, rootKey?: string) => void;
	/** 编辑器选区「添加到对话」：插入带行范围的文件引用到 composer（与资源管理器右键同语义） */
	onAddSelectionToChat?: (relPath: string, lineRange: ComposerLineRange, rootKey?: string) => void;
	/** 非焦点组锁定：编辑器只读（各组常驻面板架构下，点击组激活后解锁） */
	editorLocked?: boolean;
	/** 是否渲染工具栏行（当前架构所有组常驻渲染以稳定行高，非焦点组动作按钮经 editorLocked 禁用） */
	showToolbar?: boolean;
	/** LSP 桥取编辑器策略（多面板常驻时路由到焦点编辑器；缺省用本面板实例） */
	lspGetEditor?: () => MonacoEditorNS.IStandaloneCodeEditor | null;
	/** 编辑器顶部痕迹导航（面包屑）显示开关 */
	breadcrumbsEnabled?: boolean;
	/** 面包屑符号列表（AppMainWorkspace 经 workspace:lsp:documentSymbol 拉取后传入） */
	breadcrumbSymbols?: BreadcrumbSymbol[];
	/** 符号定位回调（面包屑符号段点击时按行号定位本面板编辑器光标） */
	onBreadcrumbSymbolClick?: (line: number) => void;
	/** diff 变更有无上报（驱动标题栏上一处/下一处更改禁用态；仅 diff 模式回调） */
	onDiffHasChanges?: (groupId: string, has: boolean) => void;
	/** 当前 tab 携带的待定位区间（tab 携带路径：与主流编辑器 selection-with-open 语义一致） */
	pendingReveal?: PendingReveal;
	/** 定位消费完成回调（成功或超时后父层清除该 tab 的 pendingReveal 字段） */
	onConsumeReveal?: (tabId: string) => void;
	/** SVG 媒体 tab 以文本方式打开（缺省图片预览） */
	mediaAsText?: boolean;
	/** SVG 图片/文本互切 */
	onToggleMediaAsText?: () => void;
	/** 媒体外部变更版本（递增触发重新签发 token） */
	mediaReloadVersion?: number;
};

/** 编辑器内容面板（活动组 portal 挂载） */
export const EditorPane = memo(function EditorPane({
	t,
	groupId,
	activeTabId,
	filePath,
	markdownPaneMode,
	setMarkdownPaneMode,
	onLoadFile,
	showPlanFileEditorChrome,
	editorPlanFileIsBuilt,
	onExecutePlanFromEditor,
	markdownPreviewContent,
	activeEditorInlineDiff,
	monacoChromeTheme,
	monacoOriginalDocumentPath,
	monacoDocumentPath,
	editorValue,
	onEditorValueChange,
	onMonacoMount,
	onMonacoDiffMount,
	editorSettings,
	modelPickerItems,
	editorPlanBuildModelId,
	setEditorPlanBuildModelId,
	awaitingReply,
	workspaceRoot,
	folders,
	tabRootKey,
	tabReadonly = false,
	tabDirty = false,
	onOpenFileAtLocation,
	onOpenFileAside,
	onAddSelectionToChat,
	editorLocked = false,
	showToolbar = true,
	lspGetEditor,
	breadcrumbsEnabled = true,
	breadcrumbSymbols,
	onBreadcrumbSymbolClick,
	onDiffHasChanges,
	pendingReveal,
	onConsumeReveal,
	mediaAsText = false,
	onToggleMediaAsText,
	mediaReloadVersion = 0,
}: EditorPaneProps) {
	// 当前文件是否为 markdown（markdownPaneMode 仅对 .md/.mdx 文件非空）
	const isMarkdownFile = isMarkdownEditorPath(filePath);
	// 媒体预览判定：SVG 切到文本后走普通 Monaco 链路
	const mediaKind = mediaPreviewKindFromPath(filePath);
	const mediaPreviewActive = isMediaPreviewActive({ filePath, mediaAsText });
	const canToggleMediaAsText = mediaKind === 'image' && isSvgPreviewPath(filePath) && onToggleMediaAsText != null;
	// 媒体工具栏刷新：递增后重新签发 token 并绕过缓存
	const [mediaReloadTick, setMediaReloadTick] = useState(0);
	// 多定义候选弹窗数据：null 表示未打开（取消/选中后清空）
	const [definitionChoices, setDefinitionChoices] = useState<DefinitionChoice[] | null>(null);
	// info 预览窗格与只读 tab（Git 错误虚拟文档）保持只读；源码模式与普通文件可编辑
	const editorReadOnly = tabReadonly || (isMarkdownFile && markdownPaneMode === 'preview');
	// Monaco 编辑器实例引用（LSP 桥与视图态存取共用）
	const editorRef = useRef<MonacoEditorNS.IStandaloneCodeEditor | null>(null);
	// diff 编辑器实例引用（标题栏 diff 导航动作经注册表路由）
	const diffEditorRef = useRef<MonacoEditorNS.IStandaloneDiffEditor | null>(null);
	// diff 订阅句柄（实例替换/卸载时释放）
	const diffSubRef = useRef<{ dispose: () => void } | null>(null);
	// 模型切换订阅句柄（活动模型登记表跟随编辑器实例）
	const modelSubRef = useRef<{ dispose: () => void } | null>(null);
	/** folders 实时引用：LSP 桥注册闭包经此读取最新多根列表（挂载早于 folders 异步到达） */
	const foldersRef = useRef<YunaFolder[]>(folders);
	foldersRef.current = folders;
	/** workspaceRoot 实时引用：LSP 桥注册闭包经此读取最新主根 */
	const workspaceRootRef = useRef<string>(workspaceRoot);
	workspaceRootRef.current = workspaceRoot;
	/** 跳转打开回调实时引用：LSP 桥注册闭包经此调用最新回调（避免冻结旧闭包） */
	const onOpenFileAtLocationRef = useRef(onOpenFileAtLocation);
	onOpenFileAtLocationRef.current = onOpenFileAtLocation;
	// Monaco 命名空间引用（挂载回调第二参数）
	const monacoNsRef = useRef<typeof import('monaco-editor') | null>(null);
	// 视图态恢复跳过标记（首次挂载不恢复旧态）
	const restoreDoneRef = useRef(false);
	// 选区浮动工具条状态（行范围 + 相对画布定位）；null 表示隐藏
	const [selectionToolbar, setSelectionToolbar] = useState<{
		startLine: number;
		endLine: number;
		top: number;
		left: number;
	} | null>(null);
	// 编辑器画布容器引用（工具条绝对定位的偏移父级）
	const monacoFillRef = useRef<HTMLDivElement | null>(null);
	// 选区/滚动订阅句柄（实例替换或卸载时释放）
	const selectionSubRef = useRef<{ dispose: () => void } | null>(null);
	const scrollSubRef = useRef<{ dispose: () => void } | null>(null);
	// 布局自愈定时器句柄（创建期容器不可见被钳制为最小尺寸时的兜底重排）
	const layoutHealTimersRef = useRef<number[]>([]);
	// 待定位区间消费循环句柄（区间变化/卸载时停止旧循环）
	const revealAttemptRef = useRef<{ cancel: () => void } | null>(null);
	// 编辑器实例挂载序号（实例更换时驱动 gutter 断点点击订阅与装饰重建）
	const [editorMountTick, setEditorMountTick] = useState(0);
	// 快速差异装饰目标实例（挂载后回填，卸载时清空）
	const [quickDiffEditor, setQuickDiffEditor] = useState<MonacoEditorNS.IStandaloneCodeEditor | null>(null);
	// 当前查看线程 id（DAP 断点 RPC 作用域；线程切换经外部 store 通知）
	const debugThreadId = useSyncExternalStore(subscribeAcpStream, getAcpVisibleThreadId, () => null);
	// 主根绝对路径（多根工作区取主 folder，缺省回退当前 workspace）
	const mainRootAbs = useMemo(
		() => folders?.find((folder) => folder.rootKey === MAIN_ROOT_KEY)?.absPath ?? workspaceRoot ?? null,
		[folders, workspaceRoot]
	);
	// 断点交互仅在可编辑的普通编辑器启用（只读 tab / diff / markdown 预览不参与）
	const breakpointGutterEnabled = !editorReadOnly && activeEditorInlineDiff == null;
	// 本实例 gutter 断点：点击切换 + 装饰绘制（每个分组实例各自独立）
	useBreakpointGutter({
		editorRef,
		mountedTick: editorMountTick,
		filePath,
		tabRootKey,
		folders,
		mainRootAbs,
		threadId: debugThreadId,
		enabled: breakpointGutterEnabled,
	});

	// 快速差异装饰壳体引用（缺失时 hook 内部跳过请求）
	const quickDiffShell = typeof window === 'undefined' ? undefined : window.yunaShell;
	// 快速差异启用条件：普通可编辑文件（只读 / diff / markdown 预览 / 媒体预览跳过）
	const quickDiffEnabled =
		quickDiffEditor != null &&
		!editorReadOnly &&
		activeEditorInlineDiff == null &&
		!mediaPreviewActive &&
		markdownPaneMode !== 'preview';
	// HEAD 与工作区行级差异：gutter 标记与 overview ruler
	useQuickDiffDecorations({
		editor: quickDiffEditor,
		rel: filePath,
		rootKey: tabRootKey || MAIN_ROOT_KEY,
		enabled: quickDiffEnabled,
		shell: quickDiffShell,
		isDirty: tabDirty,
	});

	/** 停止本面板当前的定位尝试循环（区间变化/卸载时调用） */
	const cancelRevealAttempt = useCallback(() => {
		revealAttemptRef.current?.cancel();
		revealAttemptRef.current = null;
	}, []);

	/** 立即重排本面板编辑器（按容器实际尺寸重新布局，隐藏窗口下 rect 仍可测量） */
	const healEditorLayout = useCallback(() => {
		editorRef.current?.layout();
		diffEditorRef.current?.layout();
	}, []);

	/** 调度一次布局自愈：清理旧定时器后在多个时点重排 */
	const scheduleLayoutHeal = useCallback(() => {
		for (const timer of layoutHealTimersRef.current) {
			window.clearTimeout(timer);
		}
		layoutHealTimersRef.current = scheduleEditorLayoutHeal(healEditorLayout);
	}, [healEditorLayout]);

	/** 保存当前视图态（切组/切页前快照滚动与光标） */
	const persistViewState = useCallback(() => {
		const ed = editorRef.current;
		if (ed && groupId && activeTabId) {
			saveEditorViewState(groupId, activeTabId, ed.saveViewState());
		}
	}, [groupId, activeTabId]);

	// info 常驻面板：切组/切页时面板不卸载，渲染期检测 (组，页) 变化，
	// info 先用旧实例按旧键保存上一页视图态，再重置恢复标记让新页挂载时恢复
	const lastViewTabRef = useRef<{ groupId: string; tabId: string | null } | null>(null);
	const prevViewTab = lastViewTabRef.current;
	if (prevViewTab && (prevViewTab.groupId !== groupId || prevViewTab.tabId !== activeTabId)) {
		const ed = editorRef.current;
		if (ed && prevViewTab.groupId && prevViewTab.tabId) {
			saveEditorViewState(prevViewTab.groupId, prevViewTab.tabId, ed.saveViewState());
		}
		restoreDoneRef.current = false;
	}
	lastViewTabRef.current = { groupId, tabId: activeTabId };

	// 切组/切页/卸载前保存视图态
	useEffect(() => {
		return () => {
			persistViewState();
		};
	}, [persistViewState]);

	/** 依据当前 Monaco 选区计算工具条定位；无选区/不可见时清除 */
	const syncSelectionToolbar = useCallback(() => {
		const ed = editorRef.current;
		const container = monacoFillRef.current;
		const sel = ed?.getSelection();
		const model = ed?.getModel();
		if (!ed || !container || !sel || sel.isEmpty() || !model) {
			setSelectionToolbar(null);
			return;
		}
		const startPos = ed.getScrolledVisiblePosition({
			lineNumber: sel.startLineNumber,
			column: sel.startColumn,
		});
		const endPos = ed.getScrolledVisiblePosition({
			lineNumber: sel.endLineNumber,
			column: sel.endColumn,
		});
		if (!startPos) {
			setSelectionToolbar(null);
			return;
		}
		const editorRect = ed.getDomNode()?.getBoundingClientRect();
		const containerRect = container.getBoundingClientRect();
		const baseTop = editorRect ? editorRect.top - containerRect.top : 0;
		const baseLeft = editorRect ? editorRect.left - containerRect.left : 0;
		// info 优先浮在选区上方；贴近顶部无处可放时落到选区下方
		const toolbarHeight = 28;
		const aboveTop = baseTop + startPos.top - toolbarHeight - 4;
		const belowTop = endPos ? baseTop + endPos.top + endPos.height + 4 : aboveTop;
		setSelectionToolbar({
			startLine: sel.startLineNumber,
			endLine: sel.endLineNumber,
			top: aboveTop >= 0 ? aboveTop : belowTop,
			left: Math.max(0, baseLeft + startPos.left),
		});
	}, []);

	// 选区工具条可见性守卫：非聚焦组/只读/diff/未接线时一律隐藏
	const canOfferAddToSelection =
		!editorLocked &&
		!editorReadOnly &&
		activeEditorInlineDiff == null &&
		typeof onAddSelectionToChat === 'function';

	// 不可用时清除残留工具条（切文件/切只读态）
	useEffect(() => {
		if (!canOfferAddToSelection) {
			setSelectionToolbar(null);
		}
	}, [canOfferAddToSelection, filePath]);

	// 包装编辑器挂载：登记引用 + 注册 LSP 桥 + 恢复该组该页视图态
	const handleMonacoMount = useCallback(
		(ed: MonacoEditorNS.IStandaloneCodeEditor, monacoNs: typeof import('monaco-editor')) => {
			editorRef.current = ed;
			// 快速差异装饰跟随普通编辑器实例（diff/预览模式不渲染本实例）
			setQuickDiffEditor(ed);
			monacoNsRef.current = monacoNs;
			// info 活动模型登记：壳体按 path 查询/释放共享模型（不依赖 Monaco 静态导入）
			const modelPath = monacoDocumentPath || filePath;
			modelSubRef.current?.dispose();
			registerMonacoLiveModel(modelPath, ed.getModel());
			modelSubRef.current = ed.onDidChangeModel(() => {
				registerMonacoLiveModel(modelPath, ed.getModel());
			});
			// 实例（重）挂载：递增序号驱动 gutter 断点订阅与装饰重建
			setEditorMountTick((tick) => tick + 1);
			const shellApi = window.yunaShell;
			if (shellApi) {
				registerLspBridge({
					shell: shellApi,
					monaco: monacoNs,
					// info 多面板常驻：LSP 动作路由到焦点编辑器（缺省用本面板实例）
					getEditor: lspGetEditor ?? (() => editorRef.current),
					// info 经 ref 读实时值：注册早于 folders/workspace 回填，且避免冻结旧回调闭包
					getWorkspaceRoot: () => workspaceRootRef.current ?? '',
					getFolders: () => foldersRef.current ?? [],
					onOpenLocation: (rel, line, rootKey) => onOpenFileAtLocationRef.current?.(rel, line, rootKey),
					// info 多定义且 peek 选择器不可用时，弹出本面板候选列表
					onChooseDefinition: (choices) => setDefinitionChoices(choices),
				});
				// info 通用 LSP provider（下载型语言服务器）：与既有 TS 通道并存，按语言让位（幂等注册）
				ensureLspProviders({
					shell: shellApi,
					monaco: monacoNs,
					getWorkspaceRoot: () => workspaceRootRef.current ?? '',
					getFolders: () => foldersRef.current ?? [],
				});
			}
			if (!restoreDoneRef.current && groupId && activeTabId) {
				const saved = takeEditorViewState(groupId, activeTabId);
				if (saved) {
					ed.restoreViewState(saved as Parameters<MonacoEditorNS.IStandaloneCodeEditor['restoreViewState']>[0]);
				}
					restoreDoneRef.current = true;
			}
			// info Ctrl+Click 直通跳转：monaco Action 打开链路对未打开文件静默失败，由 lspBridge 桥接到工作区 tab
			attachCtrlClickJump(ed, monacoNs);
			// info 选区工具条：选区变化/滚动时重算定位（多组常驻面板各自订阅本实例）
			selectionSubRef.current?.dispose();
			selectionSubRef.current = ed.onDidChangeCursorSelection(() => syncSelectionToolbar());
			scrollSubRef.current?.dispose();
			scrollSubRef.current = ed.onDidScrollChange(() => syncSelectionToolbar());
			onMonacoMount(ed, monacoNs);
			// info 创建期容器不可见（display:none/隐藏窗口）会把尺寸钳制为 5×5，多时点显式重排兜底
			scheduleLayoutHeal();
		},
		[onMonacoMount, groupId, activeTabId, lspGetEditor, syncSelectionToolbar, scheduleLayoutHeal, monacoDocumentPath, filePath]
	);

	// info 卸载仅清理本面板实例引用：LSP 桥为模块级会话单例（provider 全局路由焦点编辑器），
	// info 任一面板卸载不得拆除全局桥（否则存活面板 hover/跳转全部失效）
	useEffect(
		() => () => {
			editorRef.current = null;
			setQuickDiffEditor(null);
			monacoNsRef.current = null;
			selectionSubRef.current?.dispose();
			selectionSubRef.current = null;
			scrollSubRef.current?.dispose();
			scrollSubRef.current = null;
			cancelRevealAttempt();
		},
		[cancelRevealAttempt]
	);

	// info tab 携带定位消费（与主流编辑器 selection-with-open 语义一致）：
	// info 本面板实例的 editor ref 上定位（非全局单例），事件驱动（pendingReveal 字段变化触发），
	// info 5 秒超时才放弃并告警；消费成功后回调父层清除该 tab 的 pendingReveal 字段
	useEffect(() => {
		// 无待定位区间：停止旧循环即可
		if (!pendingReveal || !activeTabId) {
			cancelRevealAttempt();
			return undefined;
		}
		// 仅普通编辑器消费（diff 面板不定位；锁定组编辑器只读不消费，避免错位定位）
		if (activeEditorInlineDiff != null || editorLocked) {
			cancelRevealAttempt();
			return undefined;
		}
		let cancelled = false;
		/** 就绪判定：本实例模型存在且行数覆盖目标行（内容已写入） */
		const target = {
			isReady: () => {
				const model = editorRef.current?.getModel();
				return model != null && model.getLineCount() >= pendingReveal.start;
			},
			lineCount: () => editorRef.current?.getModel()?.getLineCount() ?? 0,
			apply: () => {
				const ed = editorRef.current;
				if (!ed) {
					return false;
				}
				return applyPendingReveal(ed, pendingReveal);
			},
			// info 钳制定位：内容行数已稳定但不足目标行时，区间钳制到末行后应用（旧 60 帧语义的收尾）
			clampApply: () => {
				const ed = editorRef.current;
				const model = ed?.getModel();
				if (!ed || !model) {
					return false;
				}
				// 行数钳制：目标行超出已加载行数时收敛到末行（applyPendingReveal 的行列钳制随后仍生效）
				const lc = model.getLineCount();
				const clamped: PendingReveal = {
					...pendingReveal,
					start: Math.max(1, Math.min(pendingReveal.start, lc)),
					end: Math.max(1, Math.min(pendingReveal.end, lc)),
				};
				return applyPendingReveal(ed, clamped);
			},
		};
		/** 消费结束（成功/超时）：回调父层清除该 tab 的 pendingReveal 字段 */
		const finish = (success: boolean): void => {
			if (cancelled) {
				return;
			}
			revealAttemptRef.current = null;
			if (!success) {
				// eslint-disable-next-line no-console
				console.warn('[ide] tab 定位消费超时（5s）:', activeTabId);
			}
			onConsumeReveal?.(activeTabId);
		};
		revealAttemptRef.current = revealWithTimeout(
			{
				requestFrame: (cb: () => void) => window.requestAnimationFrame(cb),
				cancelFrame: (id: number) => window.cancelAnimationFrame(id),
				now: () => performance.now(),
			},
			target,
			finish,
		);
		return () => {
			cancelled = true;
			cancelRevealAttempt();
		};
	}, [
		pendingReveal,
		activeTabId,
		activeEditorInlineDiff,
		editorLocked,
		onConsumeReveal,
		cancelRevealAttempt,
	]);

	// 窗口重新可见/获得焦点时重排：隐藏窗口内自动布局（ResizeObserver 回调不投递）无法自愈的兜底
	useEffect(() => {
		const unbind = bindEditorLayoutHealOnVisible(healEditorLayout);
		return () => {
			unbind();
			for (const timer of layoutHealTimersRef.current) {
				window.clearTimeout(timer);
			}
		};
	}, [healEditorLayout]);

	/** 上报 diff 变更有无（驱动标题栏导航按钮禁用态） */
	const reportDiffHasChanges = useCallback(
		(has: boolean) => {
			onDiffHasChanges?.(groupId, has);
		},
		[groupId, onDiffHasChanges]
	);

	/** 计算当前 diff 是否存在变更并上报 */
	const syncDiffHasChanges = useCallback(() => {
		const de = diffEditorRef.current;
		if (!de) return;
		reportDiffHasChanges((de.getLineChanges()?.length ?? 0) > 0);
	}, [reportDiffHasChanges]);

	// 包装 diff 编辑器挂载：登记实例注册表 + 订阅变更计算事件 + 透传上层回调
	const handleMonacoDiffMount = useCallback(
		(diffEditor: MonacoEditorNS.IStandaloneDiffEditor, monacoNs: typeof import('monaco-editor')) => {
			// 旧订阅与旧注册先清理（实例重挂场景）
			diffSubRef.current?.dispose();
			diffSubRef.current = null;
			diffEditorRef.current = diffEditor;
			// info diff 右侧（modified）即 tab 共享模型：登记后壳体可按 path 读取/保存
			registerMonacoLiveModel(monacoDocumentPath || filePath, diffEditor.getModifiedEditor().getModel());
			if (groupId) {
				registerDiffEditorInstance(groupId, diffEditor);
			}
			// info diff 计算异步完成：初始上报 false，onDidUpdateDiff 到达后再刷新
			reportDiffHasChanges(false);
			diffSubRef.current = diffEditor.onDidUpdateDiff(() => {
				syncDiffHasChanges();
			});
			onMonacoDiffMount(diffEditor, monacoNs);
			// info diff 面板同样存在创建期容器不可见问题，挂载后多时点显式重排兜底
			scheduleLayoutHeal();
		},
		[onMonacoDiffMount, groupId, reportDiffHasChanges, syncDiffHasChanges, scheduleLayoutHeal, monacoDocumentPath, filePath]
	);

	// diff 关闭（切换到普通编辑器）：注销实例并复位变更态
	const diffActive = activeEditorInlineDiff != null;
	useEffect(() => {
		if (diffActive) {
			return undefined;
		}
		if (groupId) {
			unregisterDiffEditorInstance(groupId);
		}
		diffEditorRef.current = null;
		diffSubRef.current?.dispose();
		diffSubRef.current = null;
		reportDiffHasChanges(false);
		return undefined;
	}, [diffActive, groupId, reportDiffHasChanges]);

	// 面板卸载：清理 diff 实例注册与订阅
	useEffect(
		() => () => {
			if (groupId) {
				unregisterDiffEditorInstance(groupId);
			}
			diffSubRef.current?.dispose();
			diffSubRef.current = null;
			diffEditorRef.current = null;
			modelSubRef.current?.dispose();
			modelSubRef.current = null;
		},
		[groupId]
	);

	// 光标行状态（面包屑符号链随光标更新；光标移动时低频 setState，仅行号变化触发）
	const [cursorLine, setCursorLine] = useState(0);

	// 订阅本面板光标行变化（实例级；实例替换时重挂订阅）
	const cursorSubRef = useRef<{ dispose: () => void } | null>(null);
	useEffect(() => {
		// info 订阅挂在编辑器实例上：面板常驻但实例随文件切换重挂，用轮询探测实例替换后补挂订阅
		const timer = window.setInterval(() => {
			const ed = editorRef.current;
			// 实例未就绪：清理旧订阅
			if (!ed) {
				cursorSubRef.current?.dispose();
				cursorSubRef.current = null;
				return;
			}
			// 已订阅同一实例：跳过
			if (cursorSubRef.current) {
				return;
			}
			// 新实例：订阅光标位置变化，行号变化才 setState
			cursorSubRef.current = ed.onDidChangeCursorPosition((e) => {
				setCursorLine(e.position.lineNumber);
			});
		}, 500);
		return () => {
			window.clearInterval(timer);
			cursorSubRef.current?.dispose();
			cursorSubRef.current = null;
		};
	}, []);

	// 符号定位：本面板编辑器揭示到目标行（面包屑符号段点击链路；
	// info 上层透传的 onBreadcrumbSymbolClick 优先（跨面板单例编辑器路由），缺省用本面板实例）
	const handleBreadcrumbSymbolClick = useCallback(
		(line: number) => {
			if (onBreadcrumbSymbolClick) {
				onBreadcrumbSymbolClick(line);
				return;
			}
			const ed = editorRef.current;
			if (!ed) {
				return;
			}
			ed.revealLineInCenter(line);
			ed.setPosition({ lineNumber: line, column: 1 });
			ed.focus();
		},
		[onBreadcrumbSymbolClick]
	);

	// 面包屑行：痕迹导航关闭时仅隐藏面包屑本体（动作按钮行保留）
	const breadcrumbNode = breadcrumbsEnabled ? (
		<EditorFileBreadcrumb
			filePath={filePath}
			t={t}
			cursorLine={cursorLine > 0 ? cursorLine : undefined}
			tabRootKey={tabRootKey}
			breadcrumbSymbols={breadcrumbSymbols}
			onBreadcrumbSymbolClick={handleBreadcrumbSymbolClick}
			onOpenFileAtLocation={onOpenFileAtLocation}
			onOpenFileAside={onOpenFileAside}
		/>
	) : null;

	// 文件路径或内容变更后防抖刷新主进程 LSP 诊断（RPC 失败静默降级保留内置诊断）
	useEffect(() => {
		// info 编辑器 TS 诊断权威 = 扩展宿主 tslf（宿主 markers）；手写 LS 编辑器诊断已停用
		if (!HANDWRITTEN_LS_EDITOR_DIAGNOSTICS_ENABLED) {
			return undefined;
		}
		const fp = filePath.trim();
		const shellApi = window.yunaShell;
		const monacoNs = monacoNsRef.current;
		// info 只读虚拟文档无磁盘实体：不发起 LSP 诊断查询
		if (!fp || !shellApi || !monacoNs || tabReadonly) {
			return undefined;
		}
		const timer = window.setTimeout(() => {
			void refreshDiagnostics(shellApi, monacoNs, editorRef.current, fp, tabRootKey);
		}, 600);
		return () => {
			window.clearTimeout(timer);
		};
	}, [filePath, editorValue, workspaceRoot, tabRootKey, tabReadonly]);

	return (
		<>
			{showToolbar ? (
			<div className="ref-editor-bc-toolbar-row">
				<div className="ref-editor-bc-toolbar-inner">
					{breadcrumbNode}
					<div className="ref-editor-bc-actions">
						{markdownPaneMode != null ? (
							<div className="ref-editor-md-mode-toggle" role="group" aria-label={t('app.editorMarkdownModeAria')}>
								<button
									type="button"
									className={`ref-editor-md-mode-btn ${markdownPaneMode === 'source' ? 'is-active' : ''}`}
									onClick={() => setMarkdownPaneMode('source')}
								>
									{t('app.editorMarkdownSource')}
								</button>
								<button
									type="button"
									className={`ref-editor-md-mode-btn ${markdownPaneMode === 'preview' ? 'is-active' : ''}`}
									onClick={() => setMarkdownPaneMode('preview')}
								>
									{t('app.editorMarkdownPreview')}
								</button>
							</div>
						) : null}
						{canToggleMediaAsText ? (
							<button
								type="button"
								className="ref-editor-md-mode-btn"
								disabled={editorLocked}
								onClick={onToggleMediaAsText}
							>
								{mediaAsText ? t('media.openAsPreview') : t('media.openAsText')}
							</button>
						) : null}
						{/* 刷新按钮：非焦点组锁定（onLoadFile 走全局单值链路，避免刷新到焦点组文件） */}
						<button
							type="button"
							className="ref-icon-tile"
							aria-label={t('app.reloadFileAria')}
							disabled={editorLocked}
							onClick={mediaPreviewActive ? () => setMediaReloadTick((value) => value + 1) : onLoadFile}
						>
							<IconRefresh />
						</button>
						{showPlanFileEditorChrome ? (
							<div className="ref-editor-plan-chrome">
								<VoidSelect
									variant="compact"
									ariaLabel={t('plan.review.model')}
									value={editorPlanBuildModelId}
									disabled={editorPlanFileIsBuilt}
									onChange={setEditorPlanBuildModelId}
									options={[
										{ value: '', label: t('plan.review.pickModel'), disabled: true },
										...modelPickerItems.map((model) => ({ value: model.id, label: model.label })),
									]}
								/>
								{editorPlanFileIsBuilt ? (
									<span className="ref-editor-plan-built" role="status">
										{t('app.planEditorBuilt')}
									</span>
								) : (
									<button
										type="button"
										className="ref-editor-plan-build-btn"
										disabled={awaitingReply || !editorPlanBuildModelId.trim() || modelPickerItems.length === 0}
										onClick={() => onExecutePlanFromEditor(editorPlanBuildModelId)}
									>
										{t('plan.review.build')}
									</button>
								)}
							</div>
						) : null}
					</div>
				</div>
			</div>
			) : null}
			<div className="ref-editor-canvas">
				{mediaPreviewActive && mediaKind ? (
					<MediaPreviewPane
						t={t}
						kind={mediaKind}
						rel={filePath}
						rootKey={tabRootKey || undefined}
						reloadVersion={mediaReloadVersion + mediaReloadTick}
						onReopenAsText={canToggleMediaAsText ? onToggleMediaAsText : undefined}
					/>
				) : (
				<div className={`ref-editor-pane${markdownPaneMode === 'preview' ? ' ref-editor-pane--md-preview' : ''}`}>
					{markdownPaneMode === 'preview' ? (
						<div className="ref-editor-md-preview-scroll" role="document" aria-label={t('app.editorMarkdownPreview')}>
							<ChatMarkdown content={markdownPreviewContent} />
						</div>
					) : (
						<div className="ref-monaco-fill" ref={monacoFillRef}>
							{activeEditorInlineDiff ? (
								<DiffEditor
									key={`diff:${filePath}`}
									height="100%"
									theme={monacoChromeTheme}
									original={activeEditorInlineDiff.originalContent}
									modified={activeEditorInlineDiff.modifiedContent ?? editorValue}
									originalModelPath={monacoOriginalDocumentPath}
									modifiedModelPath={monacoDocumentPath || filePath}
									language={languageFromFilePath(filePath)}
									onMount={handleMonacoDiffMount}
									// info modified 侧即共享缓冲模型：diff 关闭销毁会把共享模型一并销毁，必须保留
									keepCurrentModifiedModel
									options={{
										...editorSettingsToMonacoOptions(editorSettings, true),
										// info 每组常驻面板各自挂载实例：挂载时容器布局可能未就绪，需持续观测重排
										automaticLayout: true,
										// info diff 布局/空白/移动块/折叠未更改区域均由编辑器设置驱动（标题栏「更多」菜单切换）
										renderSideBySide: editorSettings.diffRenderSideBySide,
										ignoreTrimWhitespace: editorSettings.diffIgnoreTrimWhitespace,
										experimental: { showMoves: editorSettings.diffShowMoves },
										hideUnchangedRegions: { enabled: editorSettings.diffHideUnchangedRegions },
										originalEditable: false,
										enableSplitViewResizing: false,
										scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false },
									}}
								/>
							) : (
								<Editor
									key={filePath}
									height="100%"
									theme={monacoChromeTheme}
									path={monacoDocumentPath || filePath}
									language={languageFromFilePath(filePath)}
									value={editorValue}
									onChange={(value) => onEditorValueChange(value ?? '')}
									onMount={handleMonacoMount}
									// info 模型跨实例保留：切换文件/面板重挂不销毁共享缓冲（模型即未保存内容真相源，
									// info 销毁时机由 tab 终关统一接管）
									keepCurrentModel
									options={{
										...editorSettingsToMonacoOptions(editorSettings, editorReadOnly || editorLocked),
										// info 每组常驻面板各自挂载实例：挂载时容器布局可能未就绪，需持续观测重排
										automaticLayout: true,
										// info 显式开启 glyph 边距：用于绘制/点击调试断点
										glyphMargin: true,
										// info 定义 Peek 语义（与主流编辑器一致）：单定义直跳、多定义弹 peek 列表；
										// info peek 内/跳转打开链路由 editorOpener 接管转工作区 tab 打开
										definitionLinkOpensInPeek: true,
										scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false },
									}}
								/>
							)}
							{canOfferAddToSelection && selectionToolbar ? (
								<EditorSelectionToolbar
									top={selectionToolbar.top}
									left={selectionToolbar.left}
									label={t('editor.addSelectionToChat')}
									onAddToChat={() => {
										// info 点击瞬间用快照行范围定位引用；根键取当前 tab 归属（主项目缺省不写）
										onAddSelectionToChat?.(
											filePath,
											{ startLine: selectionToolbar.startLine, endLine: selectionToolbar.endLine },
											tabRootKey || undefined
										);
										setSelectionToolbar(null);
									}}
								/>
							) : null}
						</div>
					)}
				</div>
				)}
			</div>
			<DefinitionPickerModal
				open={definitionChoices !== null}
				items={definitionChoices ?? []}
				onPick={(item) => {
					// info 选中后先关窗再打开，避免弹窗残留在切换中的编辑器上
					setDefinitionChoices(null);
					onOpenFileAtLocationRef.current?.(item.rel, item.line, item.rootKey);
				}}
				onCancel={() => {
					// info 取消只关闭弹窗，不产生跳转
					setDefinitionChoices(null);
				}}
			/>
		</>
	);
});
