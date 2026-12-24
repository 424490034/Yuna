// 侧边对话面板：展示层组件（消息流 + 摘要回传 + 输入区接线）；流式会话状态由上层 TabInstance 注入
import { useCallback, useMemo, useRef, useState } from 'react';
import { ChatComposer } from '../../../../../../agent-chat/src/components/panel/ChatComposer';
import { PasteTextPreviewModal, type PasteTextPreview } from '../../../../../../agent-chat/src/components/panel/PasteTextPreviewModal';
import { ComposerOverlaysMount, type ComposerOverlaysApi } from '../../../../../../agent-chat/src/components/panel/ComposerOverlaysMount';
import { ModelPickerPopover } from '../../../../../../agent-chat/src/components/panel/ModelPickerPopover';
import { RewindPanel } from '../../../../../../agent-chat/src/components/panel/RewindPanel';
import { ComposerActionsProvider, type ComposerActionsValue } from '../../../../../../agent-chat/src/components/shell/ComposerActionsContext';
import { composerSegmentsStore, type ComposerScope } from '../../../../../../agent-chat/src/utils/composerStore';
import {
	segmentsToWireText,
	segmentsTrimmedEmpty,
	userMessageToSegments,
	type ComposerLineRange,
	type ComposerSegment,
} from '../../../../../../agent-chat/src/utils/composerSegments';
import { partsToSegments, segmentsToParts, type UserMessagePart } from '../../../../../../agent-chat/src/utils/messageParts';
import { quantizeThoughtElapsed } from '../../../../../../agent-chat/src/utils/liveTailFrameGate';
import { useThinkingTick } from '../../../../../../agent-chat/src/utils/streamingStore';
import { useTurnActions } from '../../../../../../agent-chat/src/hooks/useTurnActions';
import { useRewindSession } from '../../../../../../agent-chat/src/hooks/useRewindSession';
import { generateSideSummary } from '../../../../../../agent-chat/src/apis/sideConversationApi';
import type { UserModelEntry } from '../../../../../../agent-chat/src/utils/modelCatalog';
import { resolvePluginModelPillLabel } from '../../../../../../agent-chat/src/utils/modelSelectorIndex';
import { isAsideChatMessage, type SideConversationTab } from '../../../../../../agent-chat/src/types/threadTypes';
import type { SideConversationChatApi } from '../../hooks/sideConversationChat/useSideConversationChat';
import type { ComposerAnchorSlot } from '../../../../../../agent-chat/src/components/panel/ChatComposer';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import {
	SideConversationMessages,
	type SideLiveThoughtMeta,
	type SideOpenAgentFile,
} from './SideConversationMessages';

export interface SideConversationPanelProps {
	/** 本 Tab 数据（标题 / 起始上下文引用块） */
	tab: SideConversationTab;
	/** 流式会话控制面（上层 useSideConversationChat 注入） */
	chat: SideConversationChatApi;
	/** 父线程上下文摘要是否仍在后台生成 */
	contextPending?: boolean;
	/** 输入片段作用域（side:<threadId>，与主输入框隔离） */
	composerScope: ComposerScope;
	/** 可选模型目录（模型胶囊选择器数据源） */
	modelEntries: UserModelEntry[];
	/** 当前生效模型 id */
	selectedModelId: string;
	/** 选择模型回调（覆盖态由上层 TabInstance 管理） */
	onSelectModel: (modelId: string) => void;
	/** 关闭本 Tab 请求（上层接确认弹窗） */
	onClose: () => void;
	/** 摘要回传：填入主对话输入框 */
	onSummaryInsert: (summary: string) => void;
	/** 输入区「新建会话」：新建一条侧边对话 */
	onNewThread: () => void;
	/** 点击消息内文件 chip 打开工作区文件（宿主穿透，选填） */
	onFileClick?: (relPath: string, lineRange?: ComposerLineRange) => void;
	/** 助手正文内文件 chip 打开（宿主穿透，选填） */
	onOpenAgentFile?: SideOpenAgentFile;
	/** 助手正文内命令点击执行（宿主穿透，选填） */
	onRunCommand?: (cmd: string) => void;
	/** 分叉/回退成功后切换主会话（宿主穿透，选填） */
	onOpenThread?: (threadId: string) => void;
	/** 窗口 shell（剪贴板/回退/分叉 RPC） */
	shell: NonNullable<Window['yunaShell']> | undefined;
}

/** 摘要状态机：idle → loading → done / failed / empty */
type SummaryState = 'idle' | 'loading' | 'done' | 'failed' | 'empty';

/** 侧边对话面板主体 */
export function SideConversationPanel({
	tab,
	chat,
	contextPending = false,
	composerScope,
	modelEntries,
	selectedModelId,
	onSelectModel,
	onClose,
	onSummaryInsert,
	onNewThread,
	onFileClick,
	onOpenAgentFile,
	onRunCommand,
	onOpenThread,
	shell,
}: SideConversationPanelProps) {
	const { t } = useI18n();
	// info 思考阶段耗时心跳：仅驱动实时分析秒数刷新（订阅成立即可）
	useThinkingTick();
	/** 本面板输入区 9 个锚点引用（ChatComposer 必需） */
	const composerRichHeroRef = useRef<HTMLDivElement | null>(null);
	const composerRichBottomRef = useRef<HTMLDivElement | null>(null);
	const composerRichInlineRef = useRef<HTMLDivElement | null>(null);
	const plusAnchorHeroRef = useRef<HTMLDivElement | null>(null);
	const plusAnchorBottomRef = useRef<HTMLDivElement | null>(null);
	const plusAnchorInlineRef = useRef<HTMLDivElement | null>(null);
	const modelPillHeroRef = useRef<HTMLDivElement | null>(null);
	const modelPillBottomRef = useRef<HTMLDivElement | null>(null);
	const modelPillInlineRef = useRef<HTMLDivElement | null>(null);
	const composerGitBranchAnchorRef = useRef<HTMLButtonElement | null>(null);
	/** 面板内 Composer 浮层 API（+ 菜单 / @ / 斜杠 / URL 补全） */
	const composerOverlaysApiRef = useRef<ComposerOverlaysApi | null>(null);
	/** + 菜单 / 模型浮层锚点槽位（面板只有 bottom 一个输入槽） */
	const [plusMenuAnchorSlot, setPlusMenuAnchorSlot] = useState<ComposerAnchorSlot>('bottom');
	const [modelPickerAnchorSlot, setModelPickerAnchorSlot] = useState<ComposerAnchorSlot>('bottom');
	/** + 菜单 / 模型浮层开关 */
	const [plusMenuOpen, setPlusMenuOpen] = useState(false);
	const [modelPickerOpen, setModelPickerOpen] = useState(false);
	/** 中止请求进行中（停止按钮 loading） */
	const [stopping, setStopping] = useState(false);
	/** 摘要状态机 */
	const [summaryState, setSummaryState] = useState<SummaryState>('idle');
	/** 本作用域稳定动作集（发送读取 + 浮层写入） */
	const scopedSegments = useMemo(
		() => composerSegmentsStore.forScope(composerScope),
		[composerScope],
	);
	/** 模型胶囊文案：目录命中展示名，未命中回落 id */
	const modelPillLabel = useMemo(() => {
		// info 插件模型（plm-*）剥离 plm-<provider>: 路由前缀，胶囊只展示模型名
		if (selectedModelId.startsWith('plm-')) {
			return resolvePluginModelPillLabel([], selectedModelId);
		}
		const entry = modelEntries.find((item) => item.id === selectedModelId);
		return entry ? entry.displayName || entry.requestName || entry.id : selectedModelId;
	}, [modelEntries, selectedModelId]);
	/** 是否存在真实对话轮次（旁注注入不计入，避免未发送就进入追问态布局） */
	const hasVisibleConversation = useMemo(
		() => chat.messages.some((message) => !isAsideChatMessage(message)),
		[chat.messages],
	);

	/** 待编辑重发的用户消息目标（null=普通发送） */
	const pendingEditRef = useRef<{ visibleIndex: number; messageId?: string } | null>(null);
	/** 编辑重发提示态（输入区上方提示行显隐） */
	const [editingResend, setEditingResend] = useState(false);

	/** 回退/分叉编排（复用主对话相同 hook；回退后回读本线程消息） */
	const rewindSession = useRewindSession({
		threadId: tab.threadId,
		messages: chat.messages,
		getDraftSegments: scopedSegments.getMain,
		restoreDraft: scopedSegments.setMain,
		onReloadMessages: chat.reload,
		onOpenThread: onOpenThread ?? (async () => undefined),
		t,
		shell,
	});

	/** 编辑重发：把用户消息还原到输入区并登记待重发目标，发送时替换该轮 */
	const handleEditResend = useCallback(
		(index: number, content: string, parts?: UserMessagePart[], messageId?: string) => {
			const segments: ComposerSegment[] =
				parts && parts.length > 0 ? partsToSegments(parts) : userMessageToSegments(content);
			scopedSegments.setMain(segments);
			pendingEditRef.current = {
				visibleIndex: index,
				...(messageId ? { messageId } : {}),
			};
			setEditingResend(true);
		},
		[scopedSegments]
	);

	/** 重试本轮：以用户消息为起点截断并原样重发 */
	const handleRetryTurn = useCallback(
		(index: number, content: string, parts?: UserMessagePart[], messageId?: string) => {
			void chat.editResend({
				visibleIndex: index,
				text: content,
				...(parts && parts.length > 0 ? { parts } : {}),
				...(messageId ? { messageId } : {}),
			});
		},
		[chat]
	);

	/** 继续执行：让模型接着最近一轮产出继续 */
	const handleContinueTurn = useCallback(() => {
		void chat.continueTurn();
	}, [chat]);

	/** 取消编辑重发：清空待重发目标与输入区草稿 */
	const handleCancelEditResend = useCallback(() => {
		pendingEditRef.current = null;
		setEditingResend(false);
		scopedSegments.setMain([]);
	}, [scopedSegments]);

	/** 消息操作栏编排（复制/编辑重发/重试/继续/回退/分叉，与主对话同口径） */
	const turnActions = useTurnActions({
		t,
		messages: chat.messages,
		awaitingReply: chat.isStreaming,
		shell,
		onEditResend: handleEditResend,
		onRetryTurn: handleRetryTurn,
		onContinueTurn: handleContinueTurn,
		onRewind: rewindSession.open,
		onFork: (messageId) => void rewindSession.forkFrom(messageId),
	});

	/** 实时思考/分析元信息：思考阶段展示正文与耗时，与主对话同口径结构 */
	const liveThoughtMeta = useMemo<SideLiveThoughtMeta | null>(() => {
		if (!chat.isStreaming || chat.streamStartedAt == null) {
			return null;
		}
		const hasOutput =
			chat.liveStream.text.trim() !== '' ||
			chat.liveStream.toolPreview != null ||
			chat.liveStream.blocks.blocks.length > 0;
		const phase: SideLiveThoughtMeta['phase'] = hasOutput ? 'streaming' : 'thinking';
		const elapsed = Math.max(0, (Date.now() - chat.streamStartedAt) / 1000);
		return {
			phase,
			elapsedSeconds: quantizeThoughtElapsed(elapsed),
			streamingThinking: chat.liveStream.thinking,
		};
	}, [
		chat.isStreaming,
		chat.streamStartedAt,
		chat.liveStream.text,
		chat.liveStream.toolPreview,
		chat.liveStream.blocks,
		chat.liveStream.thinking,
	]);

	/** 发送：存在待编辑重发目标时替换该轮，否则普通追加发送 */
	const handleSend = useCallback(() => {
		const segments = scopedSegments.getMain();
		if (segmentsTrimmedEmpty(segments)) {
			return;
		}
		const text = segmentsToWireText(segments);
		const pending = pendingEditRef.current;
		pendingEditRef.current = null;
		setEditingResend(false);
		scopedSegments.setMain([]);
		if (pending) {
			void chat.editResend({
				visibleIndex: pending.visibleIndex,
				text,
				parts: segmentsToParts(segments),
				...(pending.messageId ? { messageId: pending.messageId } : {}),
			});
			return;
		}
		void chat.send(text, { segments });
	}, [scopedSegments, chat]);

	/** 纯文本直发（语音转写入口） */
	const handleSendText = useCallback(
		(text: string) => chat.send(text),
		[chat],
	);

	/** 中止当前流（请求期间停止按钮 loading） */
	const handleAbort = useCallback(async () => {
		setStopping(true);
		try {
			await chat.stop();
		} finally {
			setStopping(false);
		}
	}, [chat]);

	/** 总结并带回主对话：仅手动触发，结果只填入主输入框不发送；失败/空内容按错误信息分状态 */
	const handleSummary = useCallback(async () => {
		if (summaryState === 'loading') {
			return;
		}
		setSummaryState('loading');
		try {
			const summary = await generateSideSummary(tab.threadId);
			onSummaryInsert(summary);
			setSummaryState('done');
		} catch (error) {
			// info 空内容为确定性结果（无失败重试语义），其余一律按失败处理
			setSummaryState(error instanceof Error && error.message === 'no-content' ? 'empty' : 'failed');
		}
	}, [summaryState, tab.threadId, onSummaryInsert]);

	/** 输入区核心动作集：显式提供 Provider，避免继承 App 根上下文（主对话行为串入侧边面板） */
	const composerActions = useMemo<ComposerActionsValue>(
		() => ({
			onSend: handleSend,
			onSendText: handleSendText,
			onAbort: handleAbort,
			onNewThread,
			onExplorerOpenFile: () => undefined,
		}),
		[handleSend, handleSendText, handleAbort, onNewThread],
	);

	/** 附件粘贴边界：侧边对话暂不提供附件能力，返回空列表即丢弃粘贴附件 */
	const persistComposerAttachmentsStub = useCallback(
		async () => [],
		[],
	);

	// info 粘贴附件预览浮层（VS Code 风格虚拟粘贴附件 chip 的点击查看面）
	const [pastePreview, setPastePreview] = useState<PasteTextPreview | null>(null);

	return (
		<section className="ref-side-conversation-panel">
			<header className="ref-side-conversation-panel-header">
				<div className="ref-side-conversation-panel-titles">
					<span className="ref-side-conversation-panel-title">{tab.title}</span>
					<span className="ref-side-conversation-panel-sub">{t('sideConversation.contextLabel')}</span>
				</div>
				<button
					type="button"
					className="ref-side-conversation-panel-close"
					title={t('sideConversation.closeTab')}
					onClick={onClose}
				>
					<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
						<path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
					</svg>
				</button>
			</header>
			{contextPending ? (
				<div className="ref-side-conversation-context-status" role="status" aria-live="polite">
					<span className="ref-side-conversation-context-spinner" aria-hidden />
					<span className="ref-side-conversation-context-status-text">
						{t('sideConversation.contextGenerating')}
					</span>
				</div>
			) : null}
			{/* info 带入的上下文只注入首条 user 消息供模型参考，不再默认展示 */}
			<SideConversationMessages
				messages={chat.messages}
				liveStream={chat.liveStream}
				isStreaming={chat.isStreaming}
				liveThoughtMeta={liveThoughtMeta}
				t={t}
				onFileClick={onFileClick}
				onPasteClick={(name, text, lines) => setPastePreview({ name, text, lines })}
				onAgentFileClick={onOpenAgentFile}
				onRunCommand={onRunCommand}
				actionsFor={turnActions.actionsFor}
				onRunAction={turnActions.runAction}
				actionsLabel={t('agent.turnActions.menu')}
			/>
			<ComposerActionsProvider value={composerActions}>
				<div className="ref-side-conversation-panel-composer">
					<ChatComposer
						slot="bottom"
						sessionId={tab.threadId}
						composerScope={composerScope}
						showGitBranchRow={false}
						topSlot={
							<>
								{editingResend ? (
									<div className="ref-side-conversation-edit-hint">
										<span className="ref-side-conversation-edit-hint-text">
											{t('sideConversation.editResendHint')}
										</span>
										<button
											type="button"
											className="ref-side-conversation-edit-hint-cancel"
											onClick={handleCancelEditResend}
										>
											{t('sideConversation.editResendCancel')}
										</button>
									</div>
								) : null}
								<div className="ref-side-conversation-summary-row">
									<button
										type="button"
										className="ref-side-conversation-summary-btn"
										disabled={summaryState === 'loading'}
										onClick={() => void handleSummary()}
									>
										{summaryState === 'loading'
											? t('sideConversation.summaryLoading')
											: t('sideConversation.summaryBack')}
									</button>
									{summaryState === 'done' ? (
										<span className="ref-side-conversation-summary-status">
											{t('sideConversation.summaryInserted')}
										</span>
									) : null}
									{summaryState === 'failed' ? (
										<span className="ref-side-conversation-summary-status is-error">
											{t('sideConversation.summaryFailed')}
										</span>
									) : null}
									{summaryState === 'empty' ? (
										<span className="ref-side-conversation-summary-status">
											{t('sideConversation.summaryNoContent')}
										</span>
									) : null}
								</div>
							</>
						}
						composerRichHeroRef={composerRichHeroRef}
						composerRichBottomRef={composerRichBottomRef}
						composerRichInlineRef={composerRichInlineRef}
						plusAnchorHeroRef={plusAnchorHeroRef}
						plusAnchorBottomRef={plusAnchorBottomRef}
						plusAnchorInlineRef={plusAnchorInlineRef}
						modelPillHeroRef={modelPillHeroRef}
						modelPillBottomRef={modelPillBottomRef}
						modelPillInlineRef={modelPillInlineRef}
						composerMode="agent"
						hasConversation={hasVisibleConversation}
						composerPlaceholder={t('composer.placeholder.agent')}
						followUpComposerPlaceholder={t('composer.followup.default')}
						plusMenuOpen={plusMenuOpen}
						modelPickerOpen={modelPickerOpen}
						modelPillLabel={modelPillLabel}
						awaitingReply={chat.isStreaming}
						stopping={stopping}
						resendFromUserIndex={null}
						composerGitBranchAnchorRef={composerGitBranchAnchorRef}
						setPlusMenuAnchorSlot={setPlusMenuAnchorSlot}
						setModelPickerOpen={setModelPickerOpen}
						setPlusMenuOpen={setPlusMenuOpen}
						setModelPickerAnchorSlot={setModelPickerAnchorSlot}
						onPickImages={() => undefined}
						imageUploadSupported={false}
						pickingImages={false}
						persistComposerAttachments={persistComposerAttachmentsStub}
						syncComposerOverlays={(root, slot) => composerOverlaysApiRef.current?.syncComposerOverlays(root, slot)}
						setResendFromUserIndex={() => undefined}
						setInlineResendSegments={scopedSegments.setInline}
						slashCommandKeyDown={(e) => composerOverlaysApiRef.current?.slashCommandKeyDown(e) ?? false}
						slashConsumePendingSubmit={() =>
							composerOverlaysApiRef.current?.consumePendingCommandSubmit() ?? false
						}
						atMentionKeyDown={(e) => composerOverlaysApiRef.current?.atMentionKeyDown(e) ?? false}
						urlCompletionKeyDown={(e) => composerOverlaysApiRef.current?.urlCompletionKeyDown(e) ?? false}
						composerOverlaysEnabled
					/>
					{/* info 面板内 + 菜单浮层：仅 agent 模式可选，知识库行由控制器内部 hook 提供 */}
					<ComposerOverlaysMount
						apiRef={composerOverlaysApiRef}
						slot={plusMenuAnchorSlot}
						plusMenuOpen={plusMenuOpen}
						setPlusMenuOpen={setPlusMenuOpen}
						composerMode="agent"
						disabledModes={['plan', 'team', 'debug', 'ask']}
						setComposerSegments={scopedSegments.setMain}
						setInlineResendSegments={scopedSegments.setInline}
						composerRichHeroRef={composerRichHeroRef}
						composerRichBottomRef={composerRichBottomRef}
						composerRichInlineRef={composerRichInlineRef}
						plusAnchorHeroRef={plusAnchorHeroRef}
						plusAnchorBottomRef={plusAnchorBottomRef}
						plusAnchorInlineRef={plusAnchorInlineRef}
					/>
					{/* info 面板内模型浮层：锚点为 bottom 槽胶囊 */}
					<ModelPickerPopover
						open={modelPickerOpen}
						anchorRef={modelPickerAnchorSlot === 'bottom' ? modelPillBottomRef : modelPillHeroRef}
						items={modelEntries.map((entry) => ({
							id: entry.id,
							label: entry.displayName || entry.requestName || entry.id,
							description: entry.requestName || entry.id,
						}))}
						selectedId={selectedModelId}
						emptyHint={t('app.noModelSelected')}
						onSelectModel={onSelectModel}
						onClose={() => setModelPickerOpen(false)}
					/>
				</div>
			</ComposerActionsProvider>
			{/* info 回退面板：与主对话同口径组件，确认后截断本侧边线程后续轮次 */}
			{rewindSession.panel ? (
				<RewindPanel
					messages={chat.messages}
					startIndex={rewindSession.panel.startIndex}
					t={t}
					busy={rewindSession.busy}
					graph={rewindSession.graph}
					graphLoading={rewindSession.graphLoading}
					onConfirm={(index, messageId) => void rewindSession.confirm(index, messageId)}
					onCancel={rewindSession.close}
				/>
			) : null}
			<PasteTextPreviewModal preview={pastePreview} t={t} onClose={() => setPastePreview(null)} />
		</section>
	);
}
