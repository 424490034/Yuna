// 侧边对话面板：展示层组件（消息流 + 摘要回传 + 输入区接线）；流式会话状态由上层 TabInstance 注入
import { useCallback, useMemo, useRef, useState } from 'react';
import { ChatComposer } from '../panel/ChatComposer';
import { ComposerOverlaysMount, type ComposerOverlaysApi } from '../panel/ComposerOverlaysMount';
import { ModelPickerPopover } from '../panel/ModelPickerPopover';
import { ComposerActionsProvider, type ComposerActionsValue } from '../shell/ComposerActionsContext';
import { composerSegmentsStore, type ComposerScope } from '../../utils/composerStore';
import {
	segmentsToWireText,
	segmentsTrimmedEmpty,
	type ComposerLineRange,
} from '../../utils/composerSegments';
import { generateSideSummary } from '../../apis/sideConversationApi';
import type { UserModelEntry } from '../../utils/modelCatalog';
import type { SideConversationTab } from '../../types/threadTypes';
import type { SideConversationChatApi } from '../../hooks/sideConversationChat/useSideConversationChat';
import type { ComposerAnchorSlot } from '../panel/ChatComposer';
import { useI18n } from '../../i18n';
import { SideConversationMessages } from './SideConversationMessages';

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
}: SideConversationPanelProps) {
	const { t } = useI18n();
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
		const entry = modelEntries.find((item) => item.id === selectedModelId);
		return entry ? entry.displayName || entry.requestName || entry.id : selectedModelId;
	}, [modelEntries, selectedModelId]);

	/** 发送：读取本作用域主槽片段 → wire 文本 → 清空 → 交由会话控制面发送 */
	const handleSend = useCallback(() => {
		const segments = scopedSegments.getMain();
		if (segmentsTrimmedEmpty(segments)) {
			return;
		}
		const text = segmentsToWireText(segments);
		scopedSegments.setMain([]);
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
				t={t}
				onFileClick={onFileClick}
			/>
			<ComposerActionsProvider value={composerActions}>
				<div className="ref-side-conversation-panel-composer">
					<ChatComposer
						slot="bottom"
						composerScope={composerScope}
						showGitBranchRow={false}
						topSlot={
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
						hasConversation={chat.messages.length > 0}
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
		</section>
	);
}
