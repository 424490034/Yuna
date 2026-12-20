import {
	type Dispatch,
	type KeyboardEvent,
	type ReactNode,
	type RefObject,
	type SetStateAction,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';

import { ComposerGitBranchRow, type ComposerContextMeterState } from './ComposerGitBranchRow';
import { ComposerActionsContext } from '../shell/ComposerActionsContext';
// info 插件槽位出口：chat.composer.actions（胶囊操作条插件挂载点）
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import { PluginSlotGroup } from '../../extensions/PluginSlotGroups';
import type { PluginSlotContext } from '../../extensions/pluginSlotsCore';
import { ComposerModeIcon, composerModeLabel, type ComposerMode } from '../menus/ComposerPlusMenu';
import { ComposerRichInput } from './ComposerRichInput';
import { PasteTextPreviewModal, type PasteTextPreview } from './PasteTextPreviewModal';
import { type ComposerLineRange, type ComposerSegment, type PersistedComposerAttachment, newSegmentId, segmentsToWireText, segmentsTrimmedEmpty } from '../../utils/composerSegments';
import {
	composerSegmentsStore,
	DEFAULT_COMPOSER_SCOPE,
	useComposerSegments,
	type ComposerScope,
	type ComposerSlot,
} from '../../utils/composerStore';
import { partsToSegments } from '../../utils/messageParts';
import { isCaretAtFirstLineOf, isCaretAtLastLineOf, type ComposerHistoryHit } from '../../hooks/useComposerInputHistory';
import { placeCaretAtEndOfRichRoot, placeCaretAtStartOfRichRoot, readSegmentsFromRoot, writeSegmentsToRoot } from '../../utils/composerRichDom';
import { shouldIgnoreComposerKeyForIme } from '../../utils/composerImeGuard';
import { useAcpVisibleBound } from '../../utils/acpStreamStore';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../../shared/data/presets/codeCliTools';
import { CodeCli } from '../../../../../../../../shared/types/codeCli';
import { useI18n } from '../../i18n';
import { normalizePluginNode, parsePluginModelRoute, usePluginModelLabelRenderers } from '../../extensions/pluginSlotRenderUtils';
import {
	IconArrowUp,
	IconChevron,
	IconImageOutline,
	IconMic,
	IconStop,
	IconWaveform,
} from '../common/icons';
import { type AtComposerSlot } from '../../hooks/useComposerAtMention';
import { useSttSettings } from '../../hooks/useSttSettings';
import { useVoiceConversation } from '../../hooks/useVoiceConversation';
import type { ComposerCostData } from './ComposerCostPill';
import { markVoiceTurnPending } from '../../utils/voiceTurnSignal';
import { useComposerDraftIsolation } from '../../hooks/useComposerDraftIsolation';
import { useDshComposerInputTriggers } from '../../extensions/dshRuntime/inputTriggers/useDshComposerInputTriggers';
import { DshTriggerMenu } from '../../extensions/dshRuntime/inputTriggers/DshTriggerMenu';
// 共享输入区外壳：视觉结构单一来源，IDE 注入富输入与专属工具行
// info 直接引用输入区模块，避免经共享聚合出口带入 Markdown 的 ESM 依赖
import { Composer } from '../../../../../../../../shared/chat-ui/Composer';
import type {
	ChatUiComposerInputContext,
	ChatUiComposerSendState,
	ChatUiT,
} from '../../../../../../../../shared/chat-ui/types';

export type ComposerAnchorSlot = 'hero' | 'bottom' | 'inline';

type ComposerRef = RefObject<HTMLDivElement | null>;

interface ChatComposerProps {
	slot: ComposerAnchorSlot;
	/** 当前 IDE 线程 ID；用于保留对应 DSH session generation。 */
	sessionId?: string;
	/** 片段 store 作用域：IDE 用默认 'ide'，嵌入宿主传各自独立作用域 */
	composerScope?: ComposerScope;
	variant?: 'stacked' | 'editor-hero';
	/** composer 上方附加条（循环状态行等；仅 bottom/hero 主槽位渲染，inline 编辑态不渲染） */
	topSlot?: ReactNode;
	/** 已选模型门控：内容非空由输入区按订阅片段计算 */
	canSendReady?: boolean;
	extraClass?: string;
	showGitBranchRow?: boolean;
	/** 按当前片段计算上下文计量条数据（父级传入稳定回调，避免根组件随打字重渲染） */
	computeContextMeter?: (segments: ComposerSegment[]) => ComposerContextMeterState | null;
	/** 输入内容高度同步（父级传入稳定回调，替代根组件的渲染期测量） */
	onInputHeight?: () => void;
	/** 桌宠费用 pill 数据（会话累计 + 本轮 + 四桶；null=统计关闭自动隐藏） */
	composerCost?: ComposerCostData | null;
	composerRichHeroRef: ComposerRef;
	composerRichBottomRef: ComposerRef;
	composerRichInlineRef: ComposerRef;
	plusAnchorHeroRef: ComposerRef;
	plusAnchorBottomRef: ComposerRef;
	plusAnchorInlineRef: ComposerRef;
	modelPillHeroRef: ComposerRef;
	modelPillBottomRef: ComposerRef;
	modelPillInlineRef: ComposerRef;
	composerMode: ComposerMode;
	hasConversation: boolean;
	composerPlaceholder: string;
	followUpComposerPlaceholder: string;
	plusMenuOpen: boolean;
	modelPickerOpen: boolean;
	modelPillLabel: string;
	/** 当前生效模型条目 id（插件模型 `plm-*` 时胶囊走插件 label 让位面；未传回落纯文本标签） */
	modelPillEntryId?: string | null;
	awaitingReply: boolean;
	/** 新建会话进行中（IDE 不传，默认 false）；期间忽略 Shift+Tab 并标记输入区忙碌 */
	newThreadPending?: boolean;
	/** 模型保存中（嵌入面板传入）；期间胶囊禁用并展示 loading */
	modelSaving?: boolean;
	/** 中止生成请求中（嵌入面板传入）；期间停止按钮 loading 且禁止重复触发 */
	stopping?: boolean;
	resendFromUserIndex: number | null;
	composerGitBranchAnchorRef: RefObject<HTMLButtonElement | null>;
	/** 打开 Git 分支菜单前关闭 + / 模型选择（稳定回调，避免 git 更新带动 composer props 失效） */
	onBeforeToggleGitBranchPicker?: () => void;
	setPlusMenuAnchorSlot: (slot: ComposerAnchorSlot) => void;
	setModelPickerOpen: Dispatch<SetStateAction<boolean>>;
	setPlusMenuOpen: Dispatch<SetStateAction<boolean>>;
	setModelPickerAnchorSlot: (slot: ComposerAnchorSlot) => void;
	/** 未传时尝试使用 ComposerActionsContext（App 根已提供） */
	onAbort?: () => void;
	onSend?: () => void | Promise<void>;
	/** 直接发送已经由 DSH codec 模型化的片段。 */
	onSendSegments?: (segments: ComposerSegment[]) => void | Promise<void>;
	/** 以指定文本直接发送（语音转写等纯文本入口；可返回 Promise 以支持失败回退） */
	onSendText?: (text: string) => void | Promise<void>;
	/** 语音讨论入口（传入时渲染波形按钮；三 slot 共用） */
	onOpenVoiceDiscussion?: () => void;
	onNewThread?: () => void;
	onExplorerOpenFile?: (rel: string, lineRange?: ComposerLineRange) => void;
	/** 图片上传（多模态模型可用；门控由调用方按当前模型判定） */
	onPickImages: () => void;
	/** 当前模型是否支持图片输入（false 时图片入口禁用） */
	imageUploadSupported: boolean;
	/** 图片选择进行中（防重入 loading） */
	pickingImages: boolean;
	persistComposerAttachments: (files: File[]) => Promise<PersistedComposerAttachment[]>;
	syncComposerOverlays: (root: HTMLElement, slot: AtComposerSlot) => void;
	setResendFromUserIndex: Dispatch<SetStateAction<number | null>>;
	setInlineResendSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
	slashCommandKeyDown: (e: KeyboardEvent<HTMLDivElement>) => boolean;
	/** 取回并清空「斜杠命令 Enter 采纳后待提交」标记；未传时 Enter 采纳后不自动发送 */
	slashConsumePendingSubmit?: () => boolean;
	atMentionKeyDown: (e: KeyboardEvent<HTMLDivElement>) => boolean;
	urlCompletionKeyDown: (e: KeyboardEvent<HTMLDivElement>) => boolean;
	/** 输入历史浏览（↑/↓ 切换最近输入；浏览态内编辑即退出；返回条目 + 光标锚点） */
	onComposerHistory?: (dir: 1 | -1) => ComposerHistoryHit | null;
	/** 是否处于历史浏览态（空态门控：浏览态外有内容时 ↑↓ 纯光标移动） */
	isBrowsingComposerHistory?: () => boolean;
	/** 嵌入宿主开启面板内 Composer 浮层（+ / @ / 斜杠 / URL）；IDE 由 AppShellOverlays 承载，不传 */
	composerOverlaysEnabled?: boolean;
	/** 输入框左侧前缀（宿主定制，如终端模式选择器） */
	senderPrefix?: ReactNode;
	/** 输入区底部扩展（宿主定制，不传时不渲染） */
	footer?: ReactNode;
	/** 插件槽位上下文（未传时操作条不渲染插件出口） */
	slotContext?: PluginSlotContext;
}

export function ChatComposer({
	slot,
	sessionId,
	composerScope = DEFAULT_COMPOSER_SCOPE,
	variant = 'stacked',
	topSlot,
	canSendReady = true,
	extraClass,
	showGitBranchRow = true,
	computeContextMeter,
	onInputHeight,
	composerCost = null,
	composerRichHeroRef,
	composerRichBottomRef,
	composerRichInlineRef,
	plusAnchorHeroRef,
	plusAnchorBottomRef,
	plusAnchorInlineRef,
	modelPillHeroRef,
	modelPillBottomRef,
	modelPillInlineRef,
	composerMode,
	hasConversation,
	composerPlaceholder,
	followUpComposerPlaceholder,
	plusMenuOpen,
	modelPickerOpen,
	modelPillLabel,
	modelPillEntryId = null,
	awaitingReply,
	newThreadPending = false,
	modelSaving = false,
	stopping = false,
	resendFromUserIndex,
	composerGitBranchAnchorRef,
	onBeforeToggleGitBranchPicker,
	setPlusMenuAnchorSlot,
	setModelPickerOpen,
	setPlusMenuOpen,
	setModelPickerAnchorSlot,
	onAbort,
	onSend,
	onSendSegments,
	onSendText,
	onOpenVoiceDiscussion,
	onNewThread,
	onExplorerOpenFile,
	onPickImages,
	imageUploadSupported,
	pickingImages,
	persistComposerAttachments,
	syncComposerOverlays,
	setResendFromUserIndex,
	setInlineResendSegments,
	slashCommandKeyDown,
	slashConsumePendingSubmit,
	atMentionKeyDown,
	urlCompletionKeyDown,
	onComposerHistory,
	isBrowsingComposerHistory,
	senderPrefix,
	footer,
	slotContext,
}: ChatComposerProps) {
	const { t } = useI18n();
	/** 共享外壳文案适配：外壳默认区域在 IDE 全部被注入替代，仅保证签名满足 */
	const composerT = useCallback<ChatUiT>((key, fallback) => t(key) || fallback, [t]);
	// info 插件模型徽标触发面（官方 ModelSelect placement='trigger' 契约）：会话生效模型为
	//      插件模型（plm-*）且 label 槽有注册时，胶囊名由插件 label 渲染（foreign 行回放宿主名）
	const pillLabelRenderers = usePluginModelLabelRenderers();
	/** 输入片段槽位：内联编辑使用独立槽，其余共用主槽 */
	const segmentSlot: ComposerSlot = slot === 'inline' ? 'inline' : 'main';
	/** 当前宿主作用域的稳定动作集 */
	const scopedSegments = useMemo(
		() => composerSegmentsStore.forScope(composerScope),
		[composerScope]
	);
	/** 订阅当前槽片段：只有输入区子树随打字重渲染，根组件不参与 */
	const segments = useComposerSegments(segmentSlot, composerScope);
	/** 当前槽写入器（引用稳定，可直接作为 setState 使用） */
	const setSegments = segmentSlot === 'inline' ? scopedSegments.setInline : scopedSegments.setMain;
	/** 发送可用：已选模型且内容非空（chip 占位不计入有效文本） */
	const canSend = canSendReady && !segmentsTrimmedEmpty(segments);
	/** 上下文计量条：按当前片段在输入区内计算 */
	const composerContextMeter = useMemo(
		() => (computeContextMeter ? computeContextMeter(segments) : null),
		[computeContextMeter, segments]
	);
	/** 片段变化后同步输入框高度（程序化清空/回填同样生效） */
	useEffect(() => {
		onInputHeight?.();
	}, [segments, onInputHeight]);
	/** 斜杠命令 /model /switch：打开当前窗口的模型选择面板 */
	useEffect(() => {
		const openPicker = (): void => setModelPickerOpen(true);
		window.addEventListener('yuna-shell:openModelPicker', openPicker);
		return () => window.removeEventListener('yuna-shell:openModelPicker', openPicker);
	}, [setModelPickerOpen]);
	const injected = useContext(ComposerActionsContext);
	const onSendFn = injected?.onSend ?? onSend;
	const onSendSegmentsFn = injected?.onSendSegments ?? onSendSegments;
	const onAbortFn = injected?.onAbort ?? onAbort;
	const onNewThreadFn = injected?.onNewThread ?? onNewThread;
	const onExplorerOpenFileFn = injected?.onExplorerOpenFile ?? onExplorerOpenFile;
	// info 粘贴附件预览浮层（VS Code 风格虚拟粘贴附件 chip 的点击查看面）
	const [pastePreview, setPastePreview] = useState<PasteTextPreview | null>(null);
	/** 粘贴附件命名文案（VS Code "Pasted text #N" 的 i18n 形态） */
	const formatPasteName = useCallback((index: number) => t('composer.pasteName', { n: String(index) }), [t]);
	// info 发送入口的渲染期镜像：草稿同步回流后按最新宿主闭包派发，保证发送读到完整内容
	const onSendLatestRef = useRef<(() => void | Promise<void>) | undefined>(onSendFn);
	onSendLatestRef.current = onSendFn;
	// info 输入草稿下沉：按键只驱动输入区自身重渲染，宿主状态按防抖窗口合并回流
	const {
		draft: draftSegments,
		setDraft: setDraftSegments,
		flush: flushDraftSegments,
	} = useComposerDraftIsolation({ value: segments, onCommit: setSegments });
	if (!onSendFn || !onAbortFn || !onNewThreadFn || !onExplorerOpenFileFn) {
		throw new Error('ChatComposer requires onSend/onAbort/onNewThread/onExplorerOpenFile or ComposerActionsProvider');
	}
	/** 纯文本直发入口（语音转写使用；优先上下文注入） */
	const onSendTextFn = injected?.onSendText ?? onSendText;
	/** 语音输入设置 */
	const sttSettings = useSttSettings();
	/** 语音转写按策略填入草稿（不发送、不朗读） */
	const handleVoiceInsert = useCallback(
		(text: string) => {
			const trimmed = text.trim();
			if (!trimmed) {
				return;
			}
			setDraftSegments((prev) => {
				const last = prev[prev.length - 1];
				// info 与已有行内文本衔接时补一个空格，避免中英文粘连
				if (last?.kind === 'text' && last.text && !/\s$/.test(last.text)) {
					const next = prev.slice(0, -1);
					next.push({ ...last, text: `${last.text} ${trimmed}` });
					return next;
				}
				return [...prev, { id: newSegmentId(), kind: 'text', text: trimmed }];
			});
		},
		[setDraftSegments],
	);
	/** 语音转写按策略提交：发送成功后再标记语音轮次，失败交由状态机回退草稿 */
	const handleVoiceTranscript = useCallback(
		async (text: string): Promise<void> => {
			const trimmed = text.trim();
			if (!trimmed) {
				return;
			}
			// info 提交入口缺失时降级为填入草稿，避免内容丢失
			if (!onSendTextFn) {
				handleVoiceInsert(trimmed);
				return;
			}
			await onSendTextFn(trimmed);
			markVoiceTurnPending();
		},
		[handleVoiceInsert, onSendTextFn],
	);
	const voice = useVoiceConversation({
		language: sttSettings.language,
		submitTrigger: sttSettings.submitTrigger,
		onTranscript: handleVoiceTranscript,
		onInsert: handleVoiceInsert,
	});
	const {
		start: startVoice,
		stop: stopVoice,
		cancel: cancelVoice,
		clearError: clearVoiceError,
		preview: voicePreviewText,
	} = voice;
	/** 语音错误文案（含服务端细节） */
	const voiceErrorText = useMemo(() => {
		if (!voice.error) {
			return '';
		}
		const base = t(voice.error.key);
		return voice.error.detail ? `${base}（${voice.error.detail}）` : base;
	}, [voice.error, t]);
	/** 语音输入是否具备使用条件（未配置发送入口时仍可填入草稿） */
	const voiceUsable = sttSettings.enabled && !awaitingReply;
	/** 转写/请求阶段：按钮禁用并展示 loading */
	const voiceBusy =
		voice.status === 'requesting' || voice.status === 'transcribing' || voice.status === 'sending';
	/** 录音中 */
	const voiceRecording = voice.status === 'recording';
	/** 麦克风按钮提示 */
	const voiceTitle = !sttSettings.enabled
		? t('app.voiceDisabledTitle')
		: awaitingReply
			? t('app.voiceAwaitingTitle')
			: voiceRecording
				? t('app.voiceStopTitle')
				: voiceBusy
					? t('app.voiceTranscribing')
					: t('app.voiceStartTitle');
	/** 麦克风点击：开始录音 / 结束录音 */
	const handleVoiceClick = useCallback(() => {
		if (!voiceUsable || voiceBusy) {
			return;
		}
		if (voice.status === 'recording') {
			void stopVoice();
			return;
		}
		if (voice.status === 'idle') {
			clearVoiceError();
			// info 听写入口由语音状态机在录音期间避让当前朗读，结束后恢复
			void startVoice();
		}
	}, [voice.status, voiceUsable, voiceBusy, stopVoice, clearVoiceError, startVoice]);
	// info 关闭语音输入时立即释放正在使用的麦克风
	useEffect(() => {
		if (!sttSettings.enabled) {
			cancelVoice();
		}
	}, [sttSettings.enabled, cancelVoice]);
	const isHero = variant === 'editor-hero';
	const richRef =
		slot === 'hero'
			? composerRichHeroRef
			: slot === 'bottom'
				? composerRichBottomRef
				: composerRichInlineRef;
	const plusRef =
		slot === 'hero'
			? plusAnchorHeroRef
			: slot === 'bottom'
				? plusAnchorBottomRef
				: plusAnchorInlineRef;
	const modelRef =
		slot === 'hero'
			? modelPillHeroRef
			: slot === 'bottom'
				? modelPillBottomRef
				: modelPillInlineRef;
	const isBottomSlot = slot === 'bottom';
	// DSH 输入触发器挂在同一 Composer DOM 上，IDE 原有菜单在它 pass 后继续生效。
	const dshTriggers = useDshComposerInputTriggers({
		sessionId,
		root: richRef,
		segments: draftSegments,
		setSegments: setDraftSegments,
		flushSegments: flushDraftSegments,
		onModelizedSubmit: async (next) => {
			if (!onSendSegmentsFn) {
				throw new Error('当前 Composer 缺少 DSH 结构化发送入口');
			}
			await onSendSegmentsFn(next);
		},
		onFallbackSubmit: async () => {
			flushDraftSegments(true);
			await onSendFn();
		},
	});
	// info team 模式模型由团队会话配置决定，底部胶囊不显示模型选择器（与上游 team 态守卫一致）
	const showModelPicker = composerMode !== 'team';
	const inputPlaceholder =
		isBottomSlot && hasConversation ? followUpComposerPlaceholder : composerPlaceholder;
	// info 停止请求进行中：宿主传入的 stopping 与本地点击置位共同驱动按钮 loading
	const [stopPending, setStopPending] = useState(false);
	useEffect(() => {
		if (!awaitingReply) {
			setStopPending(false);
		}
	}, [awaitingReply]);
	// info 任一来源处于停止请求中即视为 pending，防重复点击
	const pendingStop = stopPending || stopping;
	const sendTitle = pendingStop
		? t('app.stopPending')
		: awaitingReply
			? t('app.stopGeneration')
			: t('app.send');
	// info ACP 绑定态：当前线程绑定编码 CLI 时，模式胶囊切换为工具名展示（该会话由 CLI 驱动）
	const acpBound = useAcpVisibleBound();
	const acpPreset = acpBound ? CODE_CLI_TOOL_PRESET_MAP[acpBound.cliId as CodeCli] : undefined;
	const acpToolName = acpPreset?.name ?? null;

	const onComposerKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
		// info 输入法组合期间 Enter/方向键属于候选词操作，不交给菜单与发送逻辑
		if (shouldIgnoreComposerKeyForIme(e)) return;
		if (dshTriggers.onKeyDown(e, e.nativeEvent.isComposing)) return;
		if (slashCommandKeyDown(e)) {
			// info 菜单采纳（Enter/Tab）后先从 DOM 回读最新片段再同步回流宿主，
			// info 否则本地草稿仍是旧查询文本，flush 会把已采纳的命令 chip 覆盖回去
			if ((e.key === 'Enter' || e.key === 'Tab') && richRef.current) {
				setDraftSegments(readSegmentsFromRoot(richRef.current));
				flushDraftSegments(true);
			}
			// info 命令行 Enter 直执：采纳回流后立即提交一次发送（补全即提交语义，无需二次回车）
			if (e.key === 'Enter' && (slashConsumePendingSubmit?.() ?? false)) {
				onSendLatestRef.current?.();
			}
			return;
		}
		if (atMentionKeyDown(e)) return;
		if (urlCompletionKeyDown(e)) return;
		if (e.key === 'Escape' && resendFromUserIndex !== null && slot === 'inline') {
			e.preventDefault();
			setResendFromUserIndex(null);
			setInlineResendSegments([]);
			return;
		}
		// info 输入历史浏览（↑ 首行取更旧 / ↓ 末行回退）：菜单未消费且历史回调存在时接管；
		// info 空态门控：输入框有内容且未处于浏览态时 ↑↓ 纯光标移动，绝不触发历史替换（防覆盖）；
		// info 仅空输入或已处于浏览态（光标在首/末行）才进入历史切换；浏览中编辑即退出浏览态，
		// info 退出后 ↑ 重新从最新条目开始（浏览为显式进入的模式，编辑即退出）；
		// info 结构化 parts 模型：@文件/图片/skill/command chip 随历史完整恢复（partsToSegments 重建）；
		// info DOM 直写替换整段内容（ComposerRichInput 聚焦态受控写回白名单不含历史替换语义，
		// 走 setSegments 会被 useLayoutEffect 拦截），写回后经 onStructureChange 回读同步共享状态；
		// info 锚点：单行条目恢复后光标在末尾（可直接续写），多行条目 ↑ 顶部 / ↓ 底部；
		// info 空数组返回值表示回到末端空态（清空输入）
		if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !awaitingReply) {
			const historyFn = onComposerHistory ?? injected?.onComposerHistory;
			const browsingFn = isBrowsingComposerHistory ?? injected?.isBrowsingComposerHistory;
			const root = richRef.current;
			if (historyFn && root) {
				// 输入框是否为空（wire 文本无有效内容；chip 占位不计入有效文本）
				const isEmptyInput = segmentsToWireText(draftSegments).trim() === '';
				// 浏览态外且有内容：↑↓ 一律放行为光标移动
				if (!isEmptyInput && !(browsingFn?.() ?? false)) {
					return;
				}
				const atBoundary =
					e.key === 'ArrowUp' ? isCaretAtFirstLineOf(root) : isCaretAtLastLineOf(root);
				if (atBoundary) {
					e.preventDefault();
					const hit = historyFn(e.key === 'ArrowUp' ? 1 : -1);
					if (hit !== null) {
						const hitSegments = partsToSegments(hit.parts);
						writeSegmentsToRoot(root, hitSegments, {
							onPreview: (rel, lineRange) => onExplorerOpenFileFn(rel, lineRange),
							onStructureChange: () => setDraftSegments(readSegmentsFromRoot(root)),
						});
						setDraftSegments(readSegmentsFromRoot(root));
						if (hit.anchor === 'start') {
							placeCaretAtStartOfRichRoot(root);
						} else {
							placeCaretAtEndOfRichRoot(root);
						}
					}
					return;
				}
			}
			return;
		}
		if (e.key === 'Tab' && e.shiftKey) {
			e.preventDefault();
			// info 新建会话进行中忽略重复触发
			if (!newThreadPending) {
				onNewThreadFn();
			}
			return;
		}
		if (e.key === 'Enter' && !e.shiftKey) {
			if (dshTriggers.submit()) {
				e.preventDefault();
				return;
			}
			e.preventDefault();
			// info 发送前同步回流草稿：宿主发送读取到最新输入（含防抖窗口内未回流的末段）
			flushDraftSegments(true);
			onSendLatestRef.current?.();
		}
	};

	/** 受控输入根渲染：把 IDE 富输入注入共享外壳 */
	const renderComposerInput = useCallback(
		(context: ChatUiComposerInputContext) => (
			<ComposerRichInput
				innerRef={richRef}
				segments={draftSegments}
				onSegmentsChange={dshTriggers.onSegmentsChange}
				className={context.className}
				placeholder={inputPlaceholder}
				onFilePreview={(rel, lineRange) => onExplorerOpenFileFn(rel, lineRange)}
				onPastePreview={(name, text, lines) => setPastePreview({ name, text, lines })}
				formatPasteName={formatPasteName}
				onComposerAttachFiles={persistComposerAttachments}
				onRichInput={(root) => syncComposerOverlays(root, slot)}
				onRichSelect={(root) => {
					syncComposerOverlays(root, slot);
					dshTriggers.onSelectionChange();
				}}
				onInputHeight={() => onInputHeight?.()}
				onKeyDown={onComposerKeyDown}
			/>
		),
		[
			richRef,
			draftSegments,
			setDraftSegments,
			inputPlaceholder,
			onExplorerOpenFileFn,
			formatPasteName,
			persistComposerAttachments,
			syncComposerOverlays,
			slot,
			onInputHeight,
			onComposerKeyDown,
			dshTriggers,
		]
	);

	/** 工具行起始区渲染：模式胶囊 + 计划槽 + 模型胶囊 */
	const renderComposerToolbarStart = useCallback(
		() => (
			<>
				{senderPrefix != null ? (
					<div className="ref-composer-sender-prefix">{senderPrefix}</div>
				) : null}
				<div className="ref-plus-anchor ref-editor-rail-mode-cluster" ref={plusRef}>
					<button
						type="button"
						className={`ref-mode-chip ref-mode-chip--${composerMode} ref-mode-chip--opens-menu is-active`}
						aria-expanded={plusMenuOpen}
						aria-haspopup="menu"
						title={t('app.addPlusTitle')}
						aria-label={t('app.addPlusAria')}
						onClick={() => {
							setPlusMenuAnchorSlot(slot);
							setModelPickerOpen(false);
							setPlusMenuOpen((open) => !open);
						}}
					>
						<ComposerModeIcon mode={composerMode} className="ref-mode-chip-ico" />
						<span className="ref-mode-chip-label">
							{composerModeLabel(composerMode, t)}
							{acpToolName ? (
								<sup
									className="ref-mode-chip-acp-plus"
									title={t('composer.acpHandoverTitle', { name: acpToolName })}
									aria-label={t('composer.acpHandoverTitle', { name: acpToolName })}
								>
									+
								</sup>
							) : null}
						</span>
						<IconChevron className="ref-mode-chip-menu-chev" />
					</button>
				</div>
				{/* info 官方 conversation.input.plan 槽（第四轮 P1）：计划模式指示插件扩展面（single） */}
				{slotContext ? (
					<PluginSlotOutlet slotId="conversation.input.plan" context={slotContext} />
				) : null}
				{showModelPicker ? (
					<div className="ref-model-pill-anchor" ref={modelRef}>
						<button
							type="button"
							className={`ref-model-pill${modelSaving ? ' is-saving' : ''}`}
							aria-expanded={modelPickerOpen}
							aria-haspopup="listbox"
							aria-busy={modelSaving || undefined}
							disabled={modelSaving}
							onClick={() => {
								if (modelSaving) {
									return;
								}
								setModelPickerAnchorSlot(slot);
								setPlusMenuOpen(false);
								setModelPickerOpen((open) => !open);
							}}
						>
							{(() => {
								// info 插件 label 让位（官方：槽位注册后宿主名胶囊消失，插件渲染整行名；
								//      触发面 owner = {provider, model, placement:'trigger', selected:true}）
								if (
									modelPillEntryId
									&& modelPillEntryId.startsWith('plm-')
									&& pillLabelRenderers.size > 0
								) {
									const route = parsePluginModelRoute(modelPillEntryId);
									const renderer = pillLabelRenderers.values().next().value;
									if (renderer) {
										try {
											const rendered = renderer({
												threadId: slotContext?.threadId ?? null,
												workspaceRoot: slotContext?.workspaceRoot ?? null,
												activeWorkflowId: slotContext?.activeWorkflowId ?? null,
												t,
												provider: { id: route.provider, name: '' },
												model: { id: route.modelId, name: modelPillLabel },
												placement: 'trigger',
												selected: true,
											} as PluginSlotContext);
											const node = normalizePluginNode(rendered);
											if (node !== null) {
												return <span className="ref-model-name">{node}</span>;
											}
										} catch {
											// info 插件渲染缺陷回落宿主纯文本名
										}
									}
								}
								return <span className="ref-model-name">{modelPillLabel}</span>;
							})()}
							{modelSaving ? (
								<span className="ref-inline-spinner" aria-hidden />
							) : (
								<IconChevron className="ref-model-chev" />
							)}
						</button>
					</div>
				) : null}
			</>
		),
		[
			senderPrefix,
			plusRef,
			composerMode,
			plusMenuOpen,
			t,
			setPlusMenuAnchorSlot,
			slot,
			setModelPickerOpen,
			setPlusMenuOpen,
			acpToolName,
			slotContext,
			modelRef,
			modelSaving,
			modelPickerOpen,
			setModelPickerAnchorSlot,
			pillLabelRenderers,
			modelPillEntryId,
			modelPillLabel,
			showModelPicker,
		]
	);

	/** 工具行附加操作渲染：图片、语音讨论、语音输入与插件动作 */
	const renderComposerToolbarEnd = useCallback(
		() => (
			<>
				<button
					type="button"
					className="ref-mic-btn"
					disabled={!imageUploadSupported || pickingImages}
					title={imageUploadSupported ? t('composer.imagePickTitle') : t('composer.imageUnsupportedTitle')}
					aria-label={imageUploadSupported ? t('composer.imagePickTitle') : t('composer.imageUnsupportedTitle')}
					onClick={() => {
						if (imageUploadSupported && !pickingImages) {
							onPickImages();
						}
					}}
				>
					<IconImageOutline className="ref-mic-btn-svg" />
				</button>
				{onOpenVoiceDiscussion ? (
					<button
						type="button"
						className="ref-mic-btn ref-voice-mic ref-vc-entry"
						data-role="composer-voice-discussion-btn"
						title={t('vc.entryTitle')}
						aria-label={t('vc.entryTitle')}
						onClick={onOpenVoiceDiscussion}
					>
						<IconWaveform className="ref-mic-btn-svg" />
					</button>
				) : null}
				<button
					type="button"
					className={`ref-mic-btn ref-voice-mic${voiceRecording ? ' is-recording' : ''}`}
					data-role="composer-voice-btn"
					disabled={!voiceUsable || voiceBusy}
					title={voiceTitle}
					aria-label={voiceTitle}
					aria-busy={voiceBusy ? true : undefined}
					aria-pressed={voiceRecording}
					onClick={handleVoiceClick}
				>
					{voiceBusy ? (
						<span className="ref-inline-spinner" aria-hidden />
					) : (
						<IconMic className="ref-mic-btn-svg" />
					)}
				</button>
				{/* info 插件操作条出口：插件可在发送按钮左侧挂载自定义动作（hero/bottom 共用，未注入上下文时不渲染） */}
				{slotContext ? <PluginSlotOutlet slotId="chat.composer.actions" context={slotContext} /> : null}
			</>
		),
		[
			t,
			imageUploadSupported,
			pickingImages,
			onPickImages,
			onOpenVoiceDiscussion,
			voiceRecording,
			voiceUsable,
			voiceBusy,
			voiceTitle,
			handleVoiceClick,
			slotContext,
		]
	);

	/** 发送/停止按钮渲染：保留原防重复与停止中文案 */
	const renderComposerSendButton = useCallback(
		(_state: ChatUiComposerSendState) => (
			<button
				type="button"
				className={`ref-send-btn ${awaitingReply ? 'is-stop' : ''}${pendingStop ? ' is-stopping' : ''}`}
				data-role="composer-send-btn"
				title={sendTitle}
				aria-label={sendTitle}
				aria-busy={awaitingReply && pendingStop ? true : undefined}
				disabled={pendingStop || (!awaitingReply && !canSend)}
				onClick={() => {
					if (pendingStop) {
						return;
					}
					if (awaitingReply) {
						setStopPending(true);
						onAbortFn();
						return;
					}
					// DSH 与 Enter 共用提交裁决；未被接管时才走 IDE 原有发送。
					if (dshTriggers.submit()) {
						return;
					}
					// info 点击发送同样先同步回流草稿，避免防抖窗口内末段内容丢失
					flushDraftSegments(true);
					onSendLatestRef.current?.();
				}}
			>
				{pendingStop ? (
					<>
						<span className="ref-inline-spinner ref-send-spinner" aria-hidden />
						<span className="ref-send-stop-text">{t('app.stopPending')}</span>
					</>
				) : awaitingReply ? (
					<IconStop className="ref-send-icon" />
				) : (
					<IconArrowUp className="ref-send-icon" />
				)}
			</button>
		),
		[awaitingReply, pendingStop, sendTitle, canSend, onAbortFn, dshTriggers, flushDraftSegments, t]
	);

	/** 官方 conversation.input.attachments 槽：附件区插件扩展面（list；紧随输入体） */
	const composerAttachmentsSlot = slotContext ? (
		<PluginSlotOutlet slotId="conversation.input.attachments" context={slotContext} />
	) : undefined;

	/** 工具行之后的语音预览、DSH 通知与错误提示 */
	const composerCapsuleFooter =
		(voiceRecording && voicePreviewText) || voiceErrorText || dshTriggers.notice ? (
			<>
				{voiceRecording && voicePreviewText ? (
					<div className="ref-voice-preview" data-role="composer-voice-preview">
						{voicePreviewText}
					</div>
				) : null}
				{voiceErrorText ? (
					<div className="ref-voice-error" role="alert">
						{voiceErrorText}
					</div>
				) : null}
				{dshTriggers.notice ? (
					<button type="button" className="ref-voice-error" role="alert" onClick={dshTriggers.dismissNotice}>
						{dshTriggers.notice}
					</button>
				) : null}
			</>
		) : undefined;

	/** 输入区底部扩展：宿主未传时不产生任何节点 */
	const composerFooter = footer != null ? <div className="ref-composer-footer">{footer}</div> : null;

	// info 底部控件行支持 bottom 与 hero 槽（inline 编辑态不挂载；showGitBranchRow 关闭时整行隐藏）
	const composerBranchRow =
		slot !== 'inline' && showGitBranchRow ? (
			<ComposerGitBranchRow
				ref={composerGitBranchAnchorRef}
				onBeforeToggleGitBranchPicker={onBeforeToggleGitBranchPicker}
				contextMeter={composerContextMeter}
				cost={composerCost}
			/>
		) : null;

	/** 卡片下方槽：分支行 + 底部扩展 */
	const composerFooterSlot =
		composerBranchRow || composerFooter ? (
			<>
				{composerBranchRow}
				{composerFooter}
			</>
		) : undefined;

	/** inline 编辑态不展示顶部槽 */
	const composerOfficialSlots = slotContext && slot !== 'inline' ? (
		<PluginSlotGroup
			slotIds={[
				'conversation.composer.bar',
				'conversation.input.placeholder',
				'conversation.input.model',
				'conversation.input.model.options',
				'conversation.input.model.pane',
				'conversation.input.model.teamIcon',
			]}
			context={slotContext}
		/>
	) : null;
	const composerTopSlot = slot === 'inline' ? undefined : (
		<>
			{topSlot}
			{composerOfficialSlots}
		</>
	);

	// info 视觉外壳交由共享 Composer 承担，IDE 通过槽位注入富输入、工具行、发送与浮层
	return (
		<Composer
			t={composerT}
			variant={isHero ? 'hero' : 'stacked'}
			extraClass={extraClass}
			busy={newThreadPending}
			topSlot={composerTopSlot}
			footerSlot={composerFooterSlot}
			afterBodySlot={composerAttachmentsSlot}
			capsuleFooterSlot={composerCapsuleFooter}
			overlaySlot={(
				<>
					<PasteTextPreviewModal preview={pastePreview} t={t} onClose={() => setPastePreview(null)} />
					{dshTriggers.controller ? <DshTriggerMenu controller={dshTriggers.controller} menu={dshTriggers.menu} headers={dshTriggers.headers} /> : null}
					{slotContext && slot !== 'inline' ? (
						<PluginSlotOutlet slotId="conversation.input.overlay" context={slotContext} />
					) : null}
				</>
			)}
			renderInput={renderComposerInput}
			renderToolbarStart={renderComposerToolbarStart}
			renderToolbarEnd={renderComposerToolbarEnd}
			renderSendButton={renderComposerSendButton}
		/>
	);
}
