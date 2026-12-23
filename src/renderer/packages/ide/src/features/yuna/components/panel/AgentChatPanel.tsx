import {
	isValidElement,
	memo,
	useCallback,
	useContext,
	useDeferredValue,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type CSSProperties,
	type ComponentProps,
	type Dispatch,
	type KeyboardEvent as ReactKeyboardEvent,
	type ReactNode,
	type RefObject,
	type SetStateAction,
} from 'react';
import { ChatMarkdown } from './ChatMarkdown';
import { AgentErrorBanner } from './AgentErrorBanner';
import { SubAgentDigestCard } from './SubAgentDigestCard';
import { GoalStatusBar } from './GoalStatusBar';
import { CompactionNoticeCard } from './CompactionNoticeCard';
import { SystemNoticeCard } from './SystemNoticeCard';
import { BranchSummaryCard } from './BranchSummaryCard';
import { AdvisorNoteCard } from './AdvisorNoteCard';
import { CompactionDividerCard } from './CompactionDividerCard';
import { ChangeReviewBar } from './ChangeReviewBar';
import { ChangeSummaryBar } from './ChangeSummaryBar';
import {
	AgentBottomTodoPanel,
	type AgentTodoItem,
	type BottomTodoLayoutMode,
} from './AgentBottomTodoPanel';
import { AgentBottomQueuePanel } from './AgentBottomQueuePanel';
// info 常驻服务列表视图（有对话的会话 + 能力开启时展示）
import { ServiceListMount } from '../services/ServiceListPanel';
// info 编码 CLI ACP 流式区与上下文用量条（T22：内部订阅 acpStreamStore）
import { AgentChatAcpStream } from './AgentChatAcpStream';
import { AgentChatAcpStallBanner } from './AgentChatAcpStallBanner';
import { AgentChatAcpPermissionCard } from './AgentChatAcpPermissionCard';
import { AgentChatAcpElicitationCard } from './AgentChatAcpElicitationCard';
import { AgentChatAcpStatusCard } from './AgentChatAcpStatusCard';
import { AgentChatAcpQueueBar } from './AgentChatAcpQueueBar';
import { AgentChatUsageBar } from './AgentChatUsageBar';
import { AgentChatStepSummary } from './AgentChatStepSummary';
// info 只读会话信息入口（身份 / 上下文计量 / 消息与费用统计）
import { SessionInfoPanel, type SessionInfoData } from './SessionInfoPanel';
// info 编码 CLI ACP 会话徽标（T23：五态 + dormant 唤醒 + 模型/模式选择器）
import { AgentChatAcpBadge } from './AgentChatAcpBadge';
import { ChatComposer, type ComposerAnchorSlot } from './ChatComposer';
import { DshActionCardTail } from './DshActionCardView';
// info 粘贴文本预览浮层（VS Code 风格虚拟粘贴附件 chip 的点击查看面）
import { PasteTextPreviewModal, type PasteTextPreview } from './PasteTextPreviewModal';
// info 插件槽位出口：chat.message.after（消息之后挂载点）与上下文类型
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import { PluginSlotGroup } from '../../extensions/PluginSlotGroups';
import type { PluginSlotContext } from '../../extensions/pluginSlotsCore';
// info 侧边对话入口：正文选区浮层与消息工具栏按钮（宿主未注入回调时不启用）
import { SideMessageSelectionPopover } from '../side-conversation/SideMessageSelectionPopover';
import { useSideSelectionPopover } from '../side-conversation/useSideSelectionPopover';
// info 语音讨论模态与 Brief 卡（ChatComposer 波形入口 + 消息流尾部 Brief 注入闭环）
import { VoiceDiscussionModal } from '../../voice-discussion/components/VoiceDiscussionModal';
import { BriefCard } from '../../voice-discussion/components/BriefCard';
import { useDiscussionRemove } from '../../voice-discussion/hooks/useDiscussionRemove';
import type { DesignBrief } from '../../../../../../../../shared/ide/discussionSettings';
// info 面板内 Composer 浮层（+/@/斜杠/URL）：仅在嵌入宿主开启时挂载，IDE 仍由 AppShellOverlays 承载
import { ComposerOverlaysMount, type ComposerOverlaysApi } from './ComposerOverlaysMount';
import { TeamBoardStrip } from './TeamBoardStrip';
import type { ComposerOverlaysCapability } from './ComposerOverlays';
import type { AtComposerSlot } from '../../hooks/useComposerAtMention';
import { ModelPickerPopover, type ModelPickerOptionsCapability } from './ModelPickerPopover';
import { PlanQuestionDialog } from './PlanQuestionDialog';
import { AskFormDialog } from './AskFormDialog';
import { createPendingQuestionInteraction, isCuaApprovalRequest } from './pendingQuestionInteraction';
// info 宿主注入的输入区动作（发送文本等）：IDE 布局经 Context 注入，未经 sharedComposerProps
import { ComposerActionsContext } from '../shell/ComposerActionsContext';
import { SkillScopeDialog } from './SkillScopeDialog';
import { RuleWizardDialog } from './RuleWizardDialog';
import { SubagentScopeDialog } from './SubagentScopeDialog';
import { ToolApprovalInlineCard, type ToolApprovalPayload } from './ToolApprovalCard';
import { normalizeToolApprovalIdleTimeoutMs } from '../../utils/toolApprovalInteraction';
import { CfgApprovalCard, type CfgApprovalDecision, type CfgApprovalPayload } from './CfgApprovalCard';
// info 只读会话徽标（只读聚焦会话子任务标识；子任务卡与右侧栏共用）
import { AgentReadOnlyBadge } from './AgentReadOnlyBadge';
// info 子代理卡片组完成度摘要（总数 + 完成比例 + 运行中/失败计数）
import { SubAgentTaskTally } from './SubAgentTaskTally';
import { AgentMistakeLimitDialog, type MistakeLimitPayload } from './AgentMistakeLimitDialog';
import { AgentFirstChunkGateDialog, type FirstChunkGatePayload } from './AgentFirstChunkGateDialog';
import { PlanReviewPanel } from './PlanReviewPanel';
import { TeamPlanReviewPanel } from './TeamPlanReviewPanel';
import { TeamPlanRevisionCard } from './TeamPlanRevisionCard';
import { TeamRoleAvatar } from '../common/TeamRoleAvatar';
import { AssistantMessageBody } from '../conversation-shared/AssistantMessageBody';
import { UserMessageBubble } from '../conversation-shared/UserMessageBubble';
import { TurnTimeline, TURN_TIMELINE_MIN_TURNS, type TurnTimelineTurn } from './TurnTimeline';
import {
	assistantMessageUsesAgentToolProtocol,
	extractLastTodosFromContent,
} from '../../utils/agentChatSegments';
import {
	useLiveAssistantActive,
	useLiveAssistantTodos,
} from '../../utils/streamingStore';
// info live 助手尾部独立订阅组件：流式 chunk 只重渲染自身，历史列表不重建
import { LiveAssistantTail } from './LiveAssistantTail';
// info 流式请求连接线：无进度相位与落定静默提示，尾部独立挂载
import { RequestConnectionLine } from './RequestConnectionLine';
import { useRequestLineMounted } from '../../hooks/requestTraceStore';
import { useSettledRequestNoteText } from '../../hooks/useRequestStatusText';
// info 消息行稳定 key：优先用落库消息 id，避免下标漂移导致重挂载
import { buildChatRowId } from '../../utils/chatRowKey';
// info 长会话窗口预算：贴底时回收顶部多余挂载行，限制同时挂载的 DOM 行数
import { resolveTrimmedWindowStart } from '../../utils/chatVirtualWindow';
import { useAgentTurnFileChanges } from '../../hooks/useAgentTurnFileChanges';
import { useCompactionDividerResume } from '../../hooks/useCompactionDividerResume';
import { useTurnActions } from '../../hooks/useTurnActions';
import { useRewindSession } from '../../hooks/useRewindSession';
import { TurnActionsBar } from './TurnActionsBar';
import { TurnActionsContextMenu } from './TurnActionsContextMenu';
import { RewindPanel } from './RewindPanel';
import { StatusToastHost } from './StatusToastHost';
import { shouldRenderTurnChangesBar, type AgentTurnFileChanges } from '../../utils/agentTurnFileChanges';
import {
	buildConversationRenderKey,
	computeTurnSectionSpacerPx,
	findLatestTurnStartUserIndex,
	findStickyUserIndexForViewport,
	resolveStickyUserIndex,
	shouldEnableLatestTurnSpacer,
	type MeasuredTurnFocusRow,
	type TurnFocusRow,
} from '../../utils/agentTurnFocus';
import {
	useAppShellChromeCore,
	useAppShellGitFiles,
	useAppShellGitMeta,
	useAppShellSettings,
} from '../shell/appShellContexts';
import { userMessageToSegments, type ComposerLineRange, type ComposerSegment } from '../../utils/composerSegments';
import {
	composerSegmentsStore,
	DEFAULT_COMPOSER_SCOPE,
	type ComposerScope,
} from '../../utils/composerStore';
import { partsToSegments, type UserMessagePart } from '../../utils/messageParts';
import type { WizardPending } from '../../hooks/useWizardPending';
import { useBottomQueuePanel } from '../../hooks/useBottomQueuePanel';
import type { TFunction } from '../../i18n';
import { isChatAssistantErrorLine } from '../../i18n';
import { type AgentPendingPatch, type TurnTokenUsage } from '../../types/ipcTypes';
import { shouldShowBottomTodoPanel } from '../../utils/bottomTodoVisibility';
import { resolveRetryUserIndex } from '../../utils/turnActionsCore';
import { debugLog } from '../../utils/debugLog';
import { isDevEnv } from './devEnv';
import { IconArrowDown, IconChevron, IconDoc, IconRefresh, IconSplitHorizontal, IconTerminal } from '../common/icons';
import { AssistantSpeakButton } from './AssistantSpeakButton';
import { ReviewChangesButton } from './ReviewChangesButton';
import { useSpeechPlayback } from '../../hooks/useSpeechPlayback';
import { consumeVoiceTurnPending, onVoicePlaybackStopRequested } from '../../utils/voiceTurnSignal';
import { type ParsedPlan, type PlanQuestion } from '../../utils/planParser';
import { isAsideChatMessage, isSystemNoticeMessage, resolveBranchSummaryMeta, type ChatMessage } from '../../types/threadTypes';
import type { TeamSessionSnapshot, TeamSessionState } from '../../hooks/teamSessionTypes';
import type {
	AgentLifecycleStatus,
	AgentUserInputRequest,
	AgentUserInputSubmission,
} from '../../types/agentSessionTypes';
import type { AgentSessionState } from '../../hooks/useAgentSession';
import { buildTeamConversationTimeline } from '../../utils/teamChatTimeline';
import {
	buildTeamSessionFromSnapshot,
	buildTeamTurnAnchors,
} from '../../utils/teamTurnHistory';
import {
	buildSubAgentAnchorIndexByToolCallId,
	collectAssistantMessageTimes,
	collectCompletedSubAgentReplies,
	collectCompactionAnchorIndices,
	filterDuplicateSubAgentReplies,
	findCompactionFallbackIndex,
	findNearestAssistantIndex,
	hasSubAgentContent,
	isSubAgentReplyRestatement,
} from '../../utils/subAgentChatProjection';
import { extractAssistantTextForDisplay } from '../../utils/agentStructuredMessage';

type SharedComposerProps = Omit<
	ComponentProps<typeof ChatComposer>,
	| 'slot'
	| 'variant'
	| 'segments'
	| 'setSegments'
	| 'canSend'
	| 'extraClass'
	| 'showGitBranchRow'
	| 'senderPrefix'
	| 'footer'
>;

export type AgentChatPanelProps = {
	layout?: 'agent-center' | 'editor-rail';
	/** 面板头部扩展（宿主定制，不传时不渲染） */
	headerExtra?: ReactNode;
	/** 输入框前缀（宿主定制，如终端模式选择器） */
	senderPrefix?: ReactNode;
	/** 消息区上方条（宿主定制，不传时不渲染） */
	aboveMessages?: ReactNode;
	/** 输入区下方 footer（宿主定制，不传时不渲染） */
	footer?: ReactNode;
	/** 输入框上方插件条（宿主注入的 chat.composer.above 出口，不传时不渲染） */
	composerTopSlot?: ReactNode;
	t: TFunction;
	hasConversation: boolean;
	/** 持久化的历史消息；live 助手气泡由面板内部通过 streamingStore 订阅合成，不从这里传入 */
	persistedMessages: ChatMessage[];
	messagesThreadId: string | null;
	currentId: string | null;
	messagesViewportRef: RefObject<HTMLDivElement | null>;
	messagesTrackRef: RefObject<HTMLDivElement | null>;
	inlineResendRootRef: RefObject<HTMLDivElement | null>;
	onMessagesScroll: () => void;
	awaitingReply: boolean;
	/** 「回合已结束、只剩后台任务在跑」：壳头据此改文案，不再表现为「正在思考…」 */
	awaitingAsyncWork?: boolean;
	/** 通用续跑进行中提示（续跑轮次/原因；useAgentChatPanelProps messageGroup 透传） */
	continuationNotice?: { round: number; maxRounds: number; reason: string } | null;
	/** 结束等待：取消该线程后台任务并收敛等待态（壳头停止入口） */
	onStopAwaitingAsyncWork?: () => void;
	/** 队列操作反馈（ok=false 时展示 text）：失败不再静默 */
	onQueueActionFeedback?: (ok: boolean, text: string) => void;
	streamStartedAtRef: RefObject<number | null>;
	firstTokenAtRef: RefObject<number | null>;
	thoughtSecondsByThread: Record<string, number>;
	lastTurnUsage: TurnTokenUsage | null;
	composerMode: ComponentProps<typeof ChatComposer>['composerMode'];
	workspace: string | null;
	workspaceBasename: string;
	knownSlashCommands: string[];
	revertedFiles: ReadonlySet<string>;
	revertedChangeKeys: ReadonlySet<string>;
	resendFromUserIndex: number | null;
	/** 是否已选模型（发送键门控；片段非空由输入区按订阅片段自行判定） */
	composerSendReady: boolean;
	/** 片段 store 作用域：IDE 缺省 'ide'，嵌入宿主传各自独立作用域避免串草稿 */
	composerScope?: ComposerScope;
	/** 面板内 Composer 浮层能力；不传时沿用 IDE 既有全局浮层（AppShellOverlays） */
	composerOverlays?: ComposerOverlaysCapability;
	sharedComposerProps: SharedComposerProps;
	onStartInlineResend: (userMessageIndex: number, content: string, parts?: UserMessagePart[], messageId?: string) => void;
	/** 重试失败轮：定位失败 assistant 消息前最近的用户消息并原样重发 */
	onRetryFailedAssistant?: (assistantMessageIndex: number, assistantMessageId?: string) => void;
	/** 侧边对话入口：消息工具栏按钮 + 正文选区浮层「在侧边对话中提问」（未注入时不启用侧边入口） */
	onAskInSideConversation?: (message: ChatMessage, messageId: string | null) => void;
	/** 后台任务入口：后台结果触发的回复操作栏按钮，点击打开当前会话后台任务抽屉 */
	onOpenAsyncJobs?: (jobId: string) => void;
	/** 侧边对话入口：正文选区浮层「发送到主对话」把选中文本作为引用块填入主输入框（未注入时浮层不挂载） */
	onAddSelectionToComposer?: (selectedText: string, messageId: string | null) => void;
	/** 重试本轮：以用户消息为起点原样重发（轮次动作菜单复用） */
	onRetryTurn?: (
		userMessageIndex: number,
		content: string,
		parts?: UserMessagePart[],
		messageId?: string
	) => void;
	/** 原生续跑：让模型接着最近一轮产出继续执行 */
	onContinueTurn?: (assistantMessageIndex: number) => void;
	/** 回退/撤销后刷新指定会话消息 */
	onReloadThreadMessages?: (threadId: string) => Promise<void> | void;
	/** 分叉后打开新会话 */
	onOpenThread?: (threadId: string) => Promise<void> | void;
	/** 刷新侧栏会话列表（Brief 落库/移除后同步归属会话筛选与摘要） */
	onRefreshThreads?: () => Promise<unknown> | void;
	onOpenWorkspaceFile: (rel: string, lineRange?: ComposerLineRange) => void;
	onOpenAgentConversationFile: (
		rel: string,
		line?: number,
		end?: number,
		options?: { diff?: string | null; allowReviewActions?: boolean }
	) => void;
	onRunCommand: (cmd: string) => void;
	pendingAgentPatches: AgentPendingPatch[];
	agentReviewBusy: boolean;
	onApplyAgentPatchOne: (id: string) => void;
	onApplyAgentPatchesAll: () => void;
	onDiscardAgentReview: () => void;
	planQuestion: PlanQuestion | null;
	onPlanQuestionSubmit: (answer: string) => void;
	onPlanQuestionSkip: () => void;
	userInputRequest: AgentUserInputRequest | null;
	onUserInputSubmit: (submission: AgentUserInputSubmission) => Promise<boolean | void>;
	wizardPending: WizardPending | null;
	setWizardPending: Dispatch<SetStateAction<WizardPending | null>>;
	executeSkillCreatorSend: (scope: 'user' | 'project', pending: WizardPending) => void;
	executeRuleWizardSend: (
		ruleScope: 'always' | 'glob' | 'manual',
		globPattern: string | undefined,
		pending: WizardPending
	) => void;
	executeSubagentWizardSend: (scope: 'user' | 'project', pending: WizardPending) => void;
	mistakeLimitRequest: MistakeLimitPayload | null;
	respondMistakeLimit: (action: 'continue' | 'stop' | 'hint', hint?: string) => void;
	firstChunkGateRequest: FirstChunkGatePayload | null;
	respondFirstChunkGate: (action: 'continue' | 'stop') => void;
	agentPlanEffectivePlan: ParsedPlan | null;
	editorPlanReviewDismissed: boolean;
	planFileRelPath: string | null;
	planFilePath: string | null;
	defaultModel: string;
	modelPickerItems: ComponentProps<typeof PlanReviewPanel>['modelItems'];
	/** 选择模型：仅四入口宿主传入时面板接管模型浮层（IDE 自带全局浮层，不传则行为不变） */
	onModelChange?: (modelId: string) => void;
	/** 模型编辑能力：宿主传入时浮层每行展示「编辑」并展开选项面板 */
	modelOptions?: ModelPickerOptionsCapability;
	planReviewIsBuilt: boolean;
	onPlanBuild: (modelId: string) => void;
	onPlanReviewClose: () => void;
	onPlanTodoToggle: (id: string) => void;
	toolApprovalRequest: ToolApprovalPayload | null;

	/** 回应工具审批（allow=false 拒绝；scope 存在时主进程记录会话内同类操作免审批） */
	respondToolApproval: (allow: boolean, scope?: 'session') => void | Promise<void>;
	/** cfg:// 设置写审批请求（三态卡数据源） */
	cfgApprovalRequest: CfgApprovalPayload | null;
	/** cfg 设置写审批决策回调（once/session/deny） */
	respondCfgApproval: (decision: CfgApprovalDecision) => void;
	/** cfg 审批提交中（禁用卡片按钮防重复提交） */
	cfgApprovalSubmitting: boolean;
	/** 审批卡「始终允许」：写入工具权限规则后放行本次调用 */
	onAllowAlwaysToolApproval?: () => void;
	/** 逐文件忽略改动条；与 Git 合并后的列表在面板内计算，避免 Git fullStatus 拖垮 useAgentChatPanelProps */
	dismissedFiles: ReadonlySet<string>;
	snapshotPaths: ReadonlySet<string>;
	/** main 进程仍持有快照、可以真撤销的相对路径集合；用于按钮置灰。 */
	revertableSnapshotPaths: ReadonlySet<string>;
	/** 撤销因为没有快照而失败时的提示文案；非空时面板顶部展示一行警告条。 */
	revertNotice: string | null;
	onDismissRevertNotice: () => void;
	/** 轮级批量保留：逐文件 agent:keepFile 后批量 dismiss，返回成功数 */
	onKeepTurnEdits: (relPaths: string[]) => Promise<number>;
	/** 轮级批量撤销：逐文件 agent:revertFile 后统一标记，返回成功数 */
	onRevertTurnEdits: (relPaths: string[]) => Promise<number>;
	/** 轮级批量 Keep/Revert 执行中：折叠条按钮据此显示 loading，防重复提交 */
	turnReviewBusy: boolean;
	/** 打开右侧 ai-changes 面板并定位到指定轮的指定文件 */
	onOpenAiChangesTurn: (turnId: string, relPath?: string) => void;
	onKeepFileEdit: (rel: string) => void;
	onRevertFileEdit: (rel: string) => void;
	showScrollToBottomButton: boolean;
	scrollMessagesToBottom: (
		behavior?: ScrollBehavior,
		options?: { protectActivePreflight?: boolean; manual?: boolean }
	) => void;
	scheduleMessagesScrollToBottom: () => void;
	/** 直接写视口 scrollTop 前登记程序化滚动守卫（可选，缺省时跳过登记） */
	registerProgrammaticBottomScrollWrite?: () => void;
	/** 会话自动滚动开关（关闭后切片回收/扩片不再重锚到底，只保持当前阅读位置） */
	autoScrollEnabled?: boolean;
	agentPlanSummaryCard: ReactNode;
	teamSession: TeamSessionState | null;
	/** 该线程全部团队轮次快照（历史时间线按轮次锚定混排） */
	teamTurns?: TeamSessionSnapshot[];
	onSelectTeamExpert: (taskId: string) => void;
	agentSession: AgentSessionState | null;
	onSelectAgentSession: (agentId: string | null, scopeAgentIds?: string[]) => void;
	onTeamPlanApprove: (proposalId: string, feedback?: string) => void;
	onTeamPlanReject: (proposalId: string, feedback?: string) => void;
	onChatPanelDropFiles: (files: File[]) => Promise<void>;
};

/** 未测量行时用于高度预算的估算高度（与旧虚拟列表 estimate 取值一致） */
const ESTIMATED_MESSAGE_ROW_PX = 160;
/** 目标：已渲染轨道总高度至少为视口高度的倍数 + 额外缓冲，避免首屏过短 */
const HEIGHT_BUDGET_VIEWPORT_MULT = 2;
const HEIGHT_BUDGET_OVERSCAN_PX = 400;
/** 贴底回收冷却时间（ms）：冷却期内不再回收，避免在 widget 高度过渡期间反复裁剪 */
const TRIM_COOLDOWN_MS = 800;
/** 顶部哨兵触发时再往上加载的近似高度（约一整屏 + 边距） */
const SCROLL_UP_LOAD_VIEWPORT_MULT = 1;
const SCROLL_UP_LOAD_EXTRA_PX = 250;

function startIndexForHeightBudget(
	len: number,
	targetContentPx: number,
	getRowHeight: (i: number) => number,
	gapPx: number
): number {
	if (len <= 0) {
		return 0;
	}
	let sum = 0;
	for (let i = len - 1; i >= 0; i--) {
		sum += getRowHeight(i);
		if (i < len - 1) {
			sum += gapPx;
		}
		if (sum >= targetContentPx) {
			return i;
		}
	}
	return 0;
}

function expandStartIndexByPixelBudget(
	currentStart: number,
	pixelBudget: number,
	getRowHeight: (i: number) => number,
	gapPx: number
): number {
	if (currentStart <= 0 || pixelBudget <= 0) {
		return currentStart;
	}
	let add = 0;
	let newStart = currentStart;
	while (newStart > 0 && add < pixelBudget) {
		newStart--;
		add += getRowHeight(newStart) + gapPx;
	}
	return newStart;
}

/** 未挂载前的视口高度预算估算：用窗口高度兜底，保证首帧切片不铺满整段历史 */
function resolveHeightBudgetGuessPx(): number {
	return typeof window !== 'undefined'
		? window.innerHeight * HEIGHT_BUDGET_VIEWPORT_MULT + HEIGHT_BUDGET_OVERSCAN_PX
		: 1200;
}

function sanitizeTeamCriteria(criteria?: readonly string[]): string[] {
	if (!criteria || criteria.length === 0) {
		return [];
	}
	return criteria.map((item) => String(item ?? '').trim()).filter(Boolean);
}

/** 子任务耗时格式化：<60s 显示秒，<60min 显示分秒，否则显示时分 */
function formatTaskElapsed(startedAt: number, closedAt: number | null): string {
	const end = closedAt ?? Date.now();
	const totalSec = Math.max(0, Math.round((end - startedAt) / 1000));
	if (totalSec < 60) {
		return `${totalSec}s`;
	}
	const min = Math.floor(totalSec / 60);
	const sec = totalSec % 60;
	if (min < 60) {
		return `${min}m ${sec}s`;
	}
	return `${Math.floor(min / 60)}h ${min % 60}m`;
}

function agentStatusLabel(t: TFunction, status: AgentLifecycleStatus): string {
	switch (status) {
		case 'running':
			return t('agent.session.status.running');
		case 'waiting_input':
			return t('agent.session.status.waiting');
		case 'completed':
			return t('agent.session.status.completed');
		case 'failed':
			return t('agent.session.status.failed');
		case 'stopped':
			return t('agent.session.status.stopped');
		case 'closed':
			return t('agent.session.status.closed');
		default:
			return status;
	}
}

type ChatRenderRow = TurnFocusRow & {
	key: string;
	className: string;
	content: ReactNode;
	dataMsgIndex?: number;
	dataPreflightFor?: number;
	dataContentBottom?: boolean;
};

export const AgentChatPanel = memo(function AgentChatPanel({
	layout = 'agent-center',
	headerExtra,
	senderPrefix,
	aboveMessages,
	footer,
	composerTopSlot,
	t,
	hasConversation,
	persistedMessages,
	messagesThreadId,
	currentId,
	messagesViewportRef,
	messagesTrackRef,
	inlineResendRootRef,
	onMessagesScroll,
	awaitingReply,
	awaitingAsyncWork = false,
	onStopAwaitingAsyncWork,
	onQueueActionFeedback,
	streamStartedAtRef,
	firstTokenAtRef,
	thoughtSecondsByThread,
	lastTurnUsage,
	composerMode,
	workspace,
	workspaceBasename,
	knownSlashCommands,
	revertedFiles,
	revertedChangeKeys,
	resendFromUserIndex,
	composerSendReady,
	composerScope = DEFAULT_COMPOSER_SCOPE,
	composerOverlays,
	sharedComposerProps,
	onStartInlineResend,
	onRetryFailedAssistant,
	onAskInSideConversation,
	onOpenAsyncJobs,
	onAddSelectionToComposer,
	onRetryTurn,
	onContinueTurn,
	onReloadThreadMessages,
	onOpenThread,
	onRefreshThreads,
	onOpenWorkspaceFile,
	onOpenAgentConversationFile,
	onRunCommand,
	pendingAgentPatches,
	agentReviewBusy,
	onApplyAgentPatchOne,
	onApplyAgentPatchesAll,
	onDiscardAgentReview,
	planQuestion,
	onPlanQuestionSubmit,
	onPlanQuestionSkip,
	userInputRequest,
	onUserInputSubmit,
	wizardPending,
	setWizardPending,
	executeSkillCreatorSend,
	executeRuleWizardSend,
	executeSubagentWizardSend,
	mistakeLimitRequest,
	respondMistakeLimit,
	firstChunkGateRequest,
	respondFirstChunkGate,
	agentPlanEffectivePlan,
	editorPlanReviewDismissed,
	planFileRelPath,
	planFilePath,
	defaultModel,
	modelPickerItems,
	onModelChange,
	modelOptions,
	planReviewIsBuilt,
	onPlanBuild,
	onPlanReviewClose,
	onPlanTodoToggle,
	toolApprovalRequest,
	respondToolApproval,
	cfgApprovalRequest,
	respondCfgApproval,
	cfgApprovalSubmitting,
	onAllowAlwaysToolApproval,
	dismissedFiles,
	snapshotPaths,
	revertableSnapshotPaths,
	revertNotice,
	onDismissRevertNotice,
	onKeepTurnEdits,
	onRevertTurnEdits,
	turnReviewBusy,
	onOpenAiChangesTurn,
	onKeepFileEdit,
	onRevertFileEdit,
	showScrollToBottomButton,
	scrollMessagesToBottom,
	scheduleMessagesScrollToBottom,
	registerProgrammaticBottomScrollWrite,
	autoScrollEnabled = true,
	agentPlanSummaryCard,
	teamSession,
	teamTurns = [],
	onSelectTeamExpert,
	agentSession,
	onSelectAgentSession,
	onTeamPlanApprove,
	onTeamPlanReject,
	onChatPanelDropFiles,
}: AgentChatPanelProps) {
	// info live 助手是否可见：仅返回布尔，delta 期间保持不变，父级不随 chunk 重渲染
	const liveAssistantActive = useLiveAssistantActive(awaitingReply);
	// info 请求连接线是否挂载：存活追踪或带异常记录的落定追踪（保留静默提示）
	const requestLineMounted = useRequestLineMounted(currentId);
	// info 请求落定异常提示：agent/plan 布局并进过程区壳头括号，不再单独占一行
	const settledRequestNote = useSettledRequestNoteText(currentId, t);
	// info 过程区壳头承接状态行：这两种布局才有独立过程区，其余布局继续用连接线行
	const preflightCarriesRequestStatus = composerMode === 'agent' || composerMode === 'plan';
	// info 旧 team 模式实时回复由团队快照渲染，不挂 live 助手尾部；v2（无 teamSession）走单代理对话，仍需 live 尾部
	const hasLiveTail = (composerMode !== 'team' || !teamSession) && liveAssistantActive;
	// info 实时 TODO：从 live blocks 派生，仅在 TODO 变化时返回新引用
	const liveAssistantTodos = useLiveAssistantTodos();
	// info 压缩展示开关（AC5）：settings 缺失时按缺省开渲染（分隔线与节省徽标可见）
	const { agentCustomization: dividerAgentCustomization } = useAppShellSettings();
	const compactionDisplay = useMemo(
		() => dividerAgentCustomization.compactionDisplay ?? { showDivider: true, showSavings: true },
		[dividerAgentCustomization.compactionDisplay]
	);
	// info 工具审批空闲超时（0=关闭；高风险工具在审批卡侧自行排除）
	const toolApprovalIdleTimeoutMs = useMemo(
		() => normalizeToolApprovalIdleTimeoutMs(dividerAgentCustomization.toolApprovalIdleTimeoutMs),
		[dividerAgentCustomization.toolApprovalIdleTimeoutMs]
	);
	// info 拒绝说明回传：先拒绝审批，再经既有用户消息通道发送说明
	// info IDE 布局把发送动作放在 ComposerActionsContext（ChatComposer 同口径取值），此处按同一优先级回退
	const composerActions = useContext(ComposerActionsContext);
	const sendTextToModel = sharedComposerProps.onSendText ?? composerActions?.onSendText;
	// info 应用壳层（语音讨论 Brief 卡片落库/移除 RPC）
	const { shell: appShell } = useAppShellChromeCore();
	// info 语音讨论：模态开合（收敛产物 Brief 以特殊消息内联持久化到当前线程消息流）
	const [voiceDiscussionOpen, setVoiceDiscussionOpen] = useState(false);
	const [voiceDiscussionResume, setVoiceDiscussionResume] = useState(false);
	/** Brief 卡归属线程 ref：brief.sessionId 是讨论会话 id（disc-*），与聊天线程 id 不同口径，按发起讨论时的线程 id 存取 */
	const voiceDiscussionThreadRef = useRef<string | null>(null);
	/** 移除讨论 API（删除会话 + 检查点文件） */
	const removeDiscussion = useDiscussionRemove();
	/** 打开语音讨论模态（新建会话语义：清 resume 标记；记录发起时线程 id 供 Brief 卡归属） */
	const openVoiceDiscussion = useCallback(() => {
		voiceDiscussionThreadRef.current = currentId;
		setVoiceDiscussionResume(false);
		setVoiceDiscussionOpen(true);
	}, [currentId]);
	/** 继续讨论：重开模态并直接恢复活跃会话（跳过引导页） */
	const continueVoiceDiscussion = useCallback(() => {
		// info 继续讨论始终归属当前线程，避免切会话后沿用旧线程导致 Brief 卡串位
		voiceDiscussionThreadRef.current = currentId;
		setVoiceDiscussionResume(true);
		setVoiceDiscussionOpen(true);
	}, [currentId]);
	/** Brief 就绪：持久化到发起讨论的归属线程消息流并刷新当前线程（无会话时自动建会话承接） */
	const handleVoiceBriefReady = useCallback(
		(brief: DesignBrief) => {
			const baseOwnerId = voiceDiscussionThreadRef.current ?? currentId;
			setVoiceDiscussionOpen(false);
			if (!appShell) {
				return;
			}
			/** 执行持久化并刷新目标线程消息 */
			const persistBrief = async (): Promise<void> => {
				let ownerId = baseOwnerId;
				let createdThread = false;
				if (!ownerId) {
					const created = (await appShell.invoke('threads:create')) as { id?: string } | null;
					if (!created?.id) {
						return;
					}
					ownerId = created.id;
					voiceDiscussionThreadRef.current = ownerId;
					createdThread = true;
				}
				const result = (await appShell.invoke('thread:appendVoiceBrief', {
					threadId: ownerId,
					brief,
				})) as { ok?: boolean } | null;
				if (result?.ok === false) {
					return;
				}
				if (createdThread) {
					await onOpenThread?.(ownerId);
					if (!onOpenThread) {
						await onRefreshThreads?.();
					}
					return;
				}
				if (ownerId === currentId) {
					await onReloadThreadMessages?.(ownerId);
				}
				await onRefreshThreads?.();
			};
			void persistBrief().catch(() => undefined);
		},
		[currentId, appShell, onOpenThread, onRefreshThreads, onReloadThreadMessages]
	);
	/** 按会话 id 移除归属线程内对应 Brief 消息（同步删除持久化 entry 并刷新） */
	const removeVoiceBriefBySessionId = useCallback(
		async (sessionId: string): Promise<boolean> => {
			const ownerId = voiceDiscussionThreadRef.current ?? currentId;
			if (ownerId == null || !appShell) {
				return false;
			}
			const target = persistedMessages.find(
				(message) => message.meta?.voiceBrief?.sessionId === sessionId
			);
			if (!target?.id) {
				return true;
			}
			const result = (await appShell.invoke('thread:removeVoiceBrief', {
				threadId: ownerId,
				messageId: target.id,
			})) as { ok?: boolean } | null;
			if (result?.ok === false) {
				return false;
			}
			await onReloadThreadMessages?.(ownerId);
			await onRefreshThreads?.();
			return true;
		},
		[currentId, appShell, persistedMessages, onReloadThreadMessages, onRefreshThreads]
	);
	/** 讨论被移除（模态内移除入口）：同步删除当前线程内对应 Brief 消息 */
	const handleVoiceBriefRemoved = useCallback(
		(sessionId: string) => {
			void removeVoiceBriefBySessionId(sessionId);
		},
		[removeVoiceBriefBySessionId]
	);
	/** 内联 Brief 卡移除讨论：删除会话 + 检查点后移除当前线程消息 */
	const handleRemoveInlineVoiceBrief = useCallback(
		async (messageId: string, sessionId: string): Promise<boolean> => {
			const ownerId = currentId;
			if (ownerId == null || !appShell) {
				return false;
			}
			const ok = await removeDiscussion(sessionId);
			if (!ok) {
				return false;
			}
			const result = (await appShell.invoke('thread:removeVoiceBrief', {
				threadId: ownerId,
				messageId,
			})) as { ok?: boolean } | null;
			if (result?.ok === false) {
				return false;
			}
			await onReloadThreadMessages?.(ownerId);
			await onRefreshThreads?.();
			return true;
		},
		[currentId, appShell, removeDiscussion, onReloadThreadMessages, onRefreshThreads]
	);
	/** 关闭语音讨论模态 */
	const closeVoiceDiscussion = useCallback(() => {
		setVoiceDiscussionOpen(false);
	}, []);
	const handleToolApprovalDenyWithMessage = useCallback(
		async (message: string) => {
			await respondToolApproval(false);
			sendTextToModel?.(message);
		},
		[respondToolApproval, sendTextToModel]
	);
	// info 「查看压缩前」跳回（AC3）：以分隔线消息 id 为锚调 thread:resumeFromSummary 恢复压缩前上下文；
	// info 成功刷新由主进程 done 事件既有链（loadMessages）驱动，失败经队列反馈通道提示可操作文案
	const { resumingId: resumingDividerId, resume: resumeFromSummary } = useCompactionDividerResume({
		threadId: messagesThreadId,
		onFeedback: onQueueActionFeedback,
	});
	const chatVisiblePersistedMessages = useMemo(
		() =>
			filterDuplicateSubAgentReplies(persistedMessages, agentSession?.agentsById).filter(
				(message) => message.display !== false
			),
		[persistedMessages, agentSession?.agentsById]
	);
	// info 可参与复述折叠的子代理回复（失败/中止不参与，异常说明必须保持可见）
	const subAgentRepliesForFold = useMemo(
		() => collectCompletedSubAgentReplies(agentSession?.agentsById),
		[agentSession?.agentsById]
	);
	// info 主要复述子代理回复的父级消息：渲染为一行汇总条，展开后仍可见完整原文
	const foldedSubAgentMessages = useMemo(() => {
		const folded = new Map<ChatMessage, string>();
		if (subAgentRepliesForFold.length === 0) {
			return folded;
		}
		for (const message of chatVisiblePersistedMessages) {
			if (message.role !== 'assistant') {
				continue;
			}
			// info 失败/中止轮与错误行属于异常说明，不折叠
			if (message.status === 'failed' || message.status === 'aborted') {
				continue;
			}
			if (isChatAssistantErrorLine(message.content, t)) {
				continue;
			}
			// info 结构化助手消息需先投影为可读文本再判定，原文是 JSON 包络
			const displayText = extractAssistantTextForDisplay(message.content);
			if (displayText && isSubAgentReplyRestatement(displayText, subAgentRepliesForFold)) {
				folded.set(message, displayText);
			}
		}
		return folded;
	}, [chatVisiblePersistedMessages, subAgentRepliesForFold, t]);
	// 是否存在活动中子 Agent（Agent 工具产物）：区分「子任务执行中」与主循环「执行工具中」指示文案；
	// 宿主条目（主循环会话，恒 running）无子任务内容，必须排除，否则文案永远显示「子任务执行中」
	const hasActiveSubAgent = useMemo(
		() =>
			Object.values(agentSession?.agentsById ?? {}).some(
				(agent) =>
					hasSubAgentContent(agent) &&
					(agent.status === 'running' || agent.status === 'waiting_input')
			),
		[agentSession]
	);
	const persistedMessageCount = chatVisiblePersistedMessages.length;
	// info 历史消息恒为持久化列表：live 助手由尾部独立组件渲染，避免每个 delta 重建整个列表
	const displayMessages = chatVisiblePersistedMessages;
	const lastAssistantMessageIndex = useMemo(() => {
		let idx = -1;
		for (let j = 0; j < displayMessages.length; j++) {
			if (displayMessages[j]!.role === 'assistant') idx = j;
		}
		return idx;
	}, [displayMessages]);
	const latestUserMessageIndex = useMemo(() => {
		for (let i = displayMessages.length - 1; i >= 0; i--) {
			const message = displayMessages[i];
			// info aside 投递消息不算最新用户消息（避免后台任务卡片抢占轮次锚点）
			if (message && message.role === 'user' && !isAsideChatMessage(message)) {
				return i;
			}
		}
		return null;
	}, [displayMessages]);
	const lastAssistantInLatestTurnIndex = useMemo(() => {
		let idx = -1;
		const start = latestUserMessageIndex ?? -1;
		for (let j = start + 1; j < displayMessages.length; j++) {
			if (displayMessages[j]!.role === 'assistant') idx = j;
		}
		return idx;
	}, [displayMessages, latestUserMessageIndex]);
	/**
	 * 待审补丁折叠条锚点：挂在最近一轮末尾 assistant 回复行内（设计约定）。
	 * pending 队列按 thread 累积（未应用/未放弃的改动跨轮保留），模型 done 时重新推送，
	 * 故始终跟随最新回复，审批入口不会被留在历史里滚出视野。
	 */
	const reviewBarAnchorIndex =
		hasConversation && pendingAgentPatches.length > 0 ? lastAssistantMessageIndex : -1;
	/** 时间轴用户轮次：非旁注的用户消息即一轮（与轮次锚点 / sticky 判定口径一致） */
	const timelineTurns = useMemo<TurnTimelineTurn[]>(() => {
		const turns: TurnTimelineTurn[] = [];
		for (let i = 0; i < displayMessages.length; i++) {
			const message = displayMessages[i];
			if (message && message.role === 'user' && !isAsideChatMessage(message)) {
				turns.push({ index: i, content: message.content });
			}
		}
		return turns;
	}, [displayMessages]);
	// info 子任务卡片锚点表：TaskCreate 工具调用 id → 挂载的 assistant 消息下标。
	// info 来源含压缩摘要消息沉淀的锚点（原消息已被压缩丢弃），解析细节见 subAgentChatProjection
	const subAgentAnchorIndexByToolCallId = useMemo(
		() => buildSubAgentAnchorIndexByToolCallId(displayMessages),
		[displayMessages]
	);
	// info 无锚点卡片的就近挂载数据源：assistant 消息下标 + 落库时间
	const subAgentAssistantMessageTimes = useMemo(
		() => collectAssistantMessageTimes(displayMessages),
		[displayMessages]
	);
	// info 压缩点下标表（锚点冗余回退数据源：压缩丢弃早期 assistant 消息后，卡片仍可挂到压缩点附近）
	const subAgentCompactionIndices = useMemo(
		() => collectCompactionAnchorIndices(displayMessages),
		[displayMessages]
	);
	const teamConversationTimeline = useMemo(
		() =>
			teamSession && composerMode === 'team' && hasConversation
				? buildTeamConversationTimeline(teamSession, displayMessages)
				: null,
		[teamSession, composerMode, hasConversation, displayMessages]
	);
	// info 历史团队轮次锚点：team 模式下最新一轮由实时/恢复会话渲染，避免重复
	const teamTurnAnchors = useMemo(() => {
		const lastTurn = teamTurns[teamTurns.length - 1];
		const sessionHasContent =
			teamSession != null &&
			(teamSession.tasks.length > 0 ||
				teamSession.timelineEntries.length > 0 ||
				teamSession.planRevisions.length > 0 ||
				teamSession.planProposal != null ||
				Boolean(teamSession.leaderMessage.trim()) ||
				Boolean(teamSession.finalSummary.trim()));
		// info 新团队轮刚发起时会话为空且原始请求不同：最新持久化轮仍交给历史渲染，不能被跳过
		const matchesCurrentRequest =
			Boolean(lastTurn?.originalUserRequest) &&
			lastTurn?.originalUserRequest === teamSession?.originalUserRequest;
		const skipLast =
			composerMode === 'team' &&
			teamSession != null &&
			lastTurn != null &&
			(!lastTurn.assistantMessageId ||
				(sessionHasContent && (matchesCurrentRequest || !lastTurn.originalUserRequest)));
		return buildTeamTurnAnchors(teamTurns, displayMessages, { skipLast });
	}, [teamTurns, displayMessages, composerMode, teamSession]);
	// info 历史轮次会话视图缓存（快照引用不变则复用）
	const teamTurnSessions = useMemo(() => {
		const map = new WeakMap<TeamSessionSnapshot, TeamSessionState>();
		for (const turn of teamTurns) {
			map.set(turn, buildTeamSessionFromSnapshot(turn));
		}
		return map;
	}, [teamTurns]);
	const shouldRenderCurrentTeamLeaderRow = useMemo(() => {
		if (!teamSession || composerMode !== 'team' || !hasConversation) {
			return false;
		}
		const workflow = teamSession.leaderWorkflow;
		const content = teamConversationTimeline?.currentLeaderMessage ?? teamSession.leaderMessage ?? '';
		const lastAssistantContent =
			[...displayMessages].reverse().find((message) => message.role === 'assistant')?.content?.trim() || '';
		const hasLiveBlocks = (workflow?.liveBlocks.blocks.length ?? 0) > 0;
		const isBootstrapping = awaitingReply && !workflow && !content.trim();
		const isWorking = Boolean(workflow?.awaitingReply) || isBootstrapping;
		const hideAsDuplicateTerminalReply =
			teamSession.phase === 'delivering' &&
			teamSession.tasks.length === 0 &&
			lastAssistantContent.length > 0 &&
			lastAssistantContent === content.trim();
		if (!content.trim() && !isWorking && !hasLiveBlocks) {
			return false;
		}
		if (hideAsDuplicateTerminalReply) {
			return false;
		}
		return true;
	}, [
		teamSession,
		composerMode,
		hasConversation,
		teamConversationTimeline,
		displayMessages,
		awaitingReply,
	]);
	const hasTeamSupplementalRows =
		(teamConversationTimeline?.entries.length ?? 0) > 0 || shouldRenderCurrentTeamLeaderRow;
	const teamLiveReplyMeta = useMemo(() => {
		if (!teamSession || composerMode !== 'team' || !hasConversation) {
			return {
				isLive: false,
				hasNarrativeContent: false,
				hasLiveBlocks: false,
				hasStreamingThinking: false,
			};
		}
		const workflow = teamSession.leaderWorkflow;
		const currentLeaderMessage = teamConversationTimeline?.currentLeaderMessage?.trim() ?? '';
		const hasLiveBlocks = (workflow?.liveBlocks.blocks.length ?? 0) > 0;
		const hasStreamingThinking = Boolean(workflow?.streamingThinking?.trim());
		const hasNarrativeContent = currentLeaderMessage.length > 0;
		return {
			isLive:
				awaitingReply ||
				Boolean(workflow?.awaitingReply) ||
				hasLiveBlocks ||
				hasStreamingThinking,
			hasNarrativeContent,
			hasLiveBlocks,
			hasStreamingThinking,
		};
	}, [teamSession, composerMode, hasConversation, teamConversationTimeline, awaitingReply]);
	const shouldUseStableTeamLiveLayout =
		composerMode === 'team' &&
		teamLiveReplyMeta.isLive;
	// info 子任务卡片按创建轮锚定分组：有锚点（TaskCreate 工具调用在已落库消息或压缩摘要元数据中）→
	// info 挂到对应 assistant 消息前；仍无锚点（运行中任务/旧数据）→ 按开始时间就近挂载，
	// info 仍无法定位才回落最新轮（防每发新消息旧卡片整体漂到最新轮）
	const subAgentTaskCardsByAnchor = useMemo(() => {
		if (resendFromUserIndex !== null) {
			return null;
		}
		const agents = Object.values(agentSession?.agentsById ?? {})
			// info 宿主条目（主循环会话）无子任务内容，不得渲染子 Agent 卡片（主循环不产生子 Agent）
			.filter((agent) => agent.parentAgentId === null && hasSubAgentContent(agent))
			.sort((a, b) => a.startedAt - b.startedAt);
		if (agents.length === 0) {
			return null;
		}
		// info 卡片组：顶部完成度摘要 + 单行卡片（状态徽章 + 只读徽章 + 标题 + 耗时）
		const renderGrid = (gridAgents: typeof agents) => (
			<div className="ref-sub-agent-task-card-group">
				<SubAgentTaskTally agents={gridAgents} t={t} />
				<div className="ref-sub-agent-task-card-grid">
					{gridAgents.map((agent) => {
						const selected = agentSession?.selectedAgentId === agent.id;
						// info 点击卡片时以同组 agent id 作为详情导航作用域，避免详情覆盖整会话所有轮次子任务
						return (
							<button
								key={agent.id}
								type="button"
								className={`ref-sub-agent-task-card ref-sub-agent-task-card--${agent.status}${selected ? ' is-selected' : ''}`}
								aria-pressed={selected}
								onClick={() => onSelectAgentSession(agent.id, gridAgents.map((item) => item.id))}
							>
								<span className={`ref-agent-session-status ref-agent-session-status--${agent.status}`}>
									{agentStatusLabel(t, agent.status)}
								</span>
								{agent.readOnly ? <AgentReadOnlyBadge label={t('agent.session.readOnly')} /> : null}
								<span className="ref-sub-agent-task-card-title">{agent.title}</span>
								<span className="ref-sub-agent-task-card-elapsed">
									{formatTaskElapsed(agent.startedAt, agent.closedAt)}
								</span>
							</button>
						);
					})}
				</div>
			</div>
		);
		const latestAgents: typeof agents = [];
		const byAnchorAgents = new Map<number, typeof agents>();
		for (const agent of agents) {
			const toolCallAnchor = agent.parentToolCallId
				? subAgentAnchorIndexByToolCallId.get(agent.parentToolCallId)
				: undefined;
			// info 真实锚点优先；缺失时按任务开始时间就近挂载（压缩丢锚点/旧数据）；
			// info 时间就近也失效（无可解析时间）时回退压缩点，避免卡片漂到最新轮
			const anchor =
				toolCallAnchor ??
				findNearestAssistantIndex(agent.startedAt, subAgentAssistantMessageTimes) ??
				findCompactionFallbackIndex(
					agent.startedAt,
					displayMessages,
					subAgentAssistantMessageTimes,
					subAgentCompactionIndices
				);
			if (anchor === undefined) {
				latestAgents.push(agent);
				continue;
			}
			const existing = byAnchorAgents.get(anchor);
			if (existing) {
				existing.push(agent);
			} else {
				byAnchorAgents.set(anchor, [agent]);
			}
		}
		const byAnchor = new Map<number, ReactNode>();
		for (const [anchor, anchorAgents] of byAnchorAgents) {
			byAnchor.set(anchor, renderGrid(anchorAgents));
		}
		return {
			latest: latestAgents.length > 0 ? renderGrid(latestAgents) : null,
			byAnchor,
		};
	}, [
		agentSession,
		displayMessages,
		onSelectAgentSession,
		resendFromUserIndex,
		t,
		subAgentAnchorIndexByToolCallId,
		subAgentAssistantMessageTimes,
		subAgentCompactionIndices,
	]);
	if (isDevEnv) {
		debugLog(`[perf] AgentChatPanel render: thread=${messagesThreadId}, messages=${displayMessages.length}, hasConv=${hasConversation}`);
	}
	/** 当前宿主作用域的稳定片段动作集（IDE 缺省 'ide'） */
	const scopedComposer = useMemo(
		() => composerSegmentsStore.forScope(composerScope),
		[composerScope]
	);
	// info 轮次右键菜单当前打开的消息下标；null 表示关闭
	const [turnActionsMenuIndex, setTurnActionsMenuIndex] = useState<number | null>(null);
	// info 失败轮重试提交中的消息键；配合 ref 防同一毫秒内重复触发
	const [retryingFailedKey, setRetryingFailedKey] = useState<string | null>(null);
	const retryingFailedRef = useRef(false);
	// info 当前已关闭错误横幅的消息键：关闭只影响本横幅，新失败轮/恢复后自动失效
	const [dismissedErrorKey, setDismissedErrorKey] = useState<string | null>(null);
	// info 粘贴附件预览浮层（VS Code 风格虚拟粘贴附件 chip 的点击查看面）
	const [pastePreview, setPastePreview] = useState<PasteTextPreview | null>(null);
	/** 关闭当前失败轮错误横幅（仅隐藏本横幅，不改变消息状态） */
	const dismissErrorBanner = useCallback((key: string) => {
		setDismissedErrorKey(key);
	}, []);
	/** 失败轮重试入口节流：请求提交期间禁用并给出忙碌反馈 */
	const handleRetryFailed = useCallback(
		(index: number, assistantMessageId?: string) => {
			if (retryingFailedRef.current || !onRetryFailedAssistant) {
				return;
			}
			retryingFailedRef.current = true;
			setRetryingFailedKey(assistantMessageId ?? `idx-${index}`);
			onRetryFailedAssistant(index, assistantMessageId);
			// info 发送链在下一宏任务启动；短暂保留忙碌态拦截连点，随后恢复可用
			window.setTimeout(() => {
				retryingFailedRef.current = false;
				setRetryingFailedKey(null);
			}, 1200);
		},
		[onRetryFailedAssistant]
	);
	/** 失败轮横幅「重试本轮」入口：复用轮次重发回调并保持忙碌反馈 */
	const handleRetryTurnBanner = useCallback(
		(index: number, assistantMessageId?: string) => {
			if (retryingFailedRef.current || !onRetryTurn) {
				return;
			}
			// info 从当前助手消息向前定位可重发的用户消息
			const userIndex = resolveRetryUserIndex(displayMessages, index);
			const userMessage = userIndex >= 0 ? displayMessages[userIndex] : undefined;
			if (!userMessage || userMessage.role !== 'user') {
				return;
			}
			retryingFailedRef.current = true;
			setRetryingFailedKey(assistantMessageId ?? `idx-${index}`);
			onRetryTurn(userIndex, userMessage.content, userMessage.parts, userMessage.id);
			window.setTimeout(() => {
				retryingFailedRef.current = false;
				setRetryingFailedKey(null);
			}, 1200);
		},
		[displayMessages, onRetryTurn]
	);
	/** 关闭轮次右键菜单 */
	const closeTurnActionsMenu = useCallback(() => {
		setTurnActionsMenuIndex(null);
	}, []);
	/** 恢复回退前草稿（文本 + 附件 chip） */
	const restoreComposerDraft = useCallback(
		(segments: ComposerSegment[]) => {
			scopedComposer.setMain(segments);
		},
		[scopedComposer]
	);
	// info 回退编排：复用主进程 checkpoint/branch 回退通道与撤销 leaf 恢复
	const rewindSession = useRewindSession({
		threadId: messagesThreadId ?? currentId,
		messages: displayMessages,
		// info 回退草稿按需读取外部 store：面板不因打字重渲染
		getDraftSegments: () => scopedComposer.getMain(),
		restoreDraft: restoreComposerDraft,
		onReloadMessages: onReloadThreadMessages,
		onOpenThread,
		t,
		shell: appShell,
	});
	// info 消息动作编排：复制/编辑重发/重试/回退/分叉统一出口
	const turnActions = useTurnActions({
		t,
		messages: displayMessages,
		awaitingReply,
		shell: appShell,
		onEditResend: onStartInlineResend,
		onRetryTurn,
		onContinueTurn,
		onRewind: rewindSession.open,
		onFork: (messageId) => void rewindSession.forkFrom(messageId),
	});
	/** 轮次菜单无障碍名称 */
	const turnActionsMenuLabel = useMemo(() => t('agent.turnActions.menu'), [t]);
	const { gitStatusOk } = useAppShellGitMeta();
	const { gitChangedPaths: _gitChangedPaths, diffPreviews: _diffPreviews } = useAppShellGitFiles();
	// useDeferredValue：git 状态/diff 批量更新时，React 优先处理用户输入（打字、拖窗），
	// 推迟 agentFileChanges 重算，避免切换工作区后的卡顿。
	const gitChangedPaths = useDeferredValue(_gitChangedPaths);
	const diffPreviews = useDeferredValue(_diffPreviews);
	const userSegsCacheRef = useRef<Map<string, ComposerSegment[]>>(new Map());
	const userPartsCacheRef = useRef<WeakMap<UserMessagePart[], ComposerSegment[]>>(new WeakMap());
	const cachedUserMessageToSegments = (
		content: string,
		parts?: UserMessagePart[]
	): ComposerSegment[] => {
		if (parts && parts.length > 0) {
			const partsCache = userPartsCacheRef.current;
			const cached = partsCache.get(parts);
			if (cached) return cached;
			const result = partsToSegments(parts);
			partsCache.set(parts, result);
			return result;
		}
		const cache = userSegsCacheRef.current;
		const cacheKey = `${knownSlashCommands.join('\u241f')}::${content}`;
		const cached = cache.get(cacheKey);
		if (cached) return cached;
		const result = userMessageToSegments(content, undefined, knownSlashCommands);
		cache.set(cacheKey, result);
		return result;
	};
	// 按轮聚合文件改动（审阅改动折叠条数据源）：内部分段缓存避免流式全量重解析
	const { barAnchorByAssistantIndex } = useAgentTurnFileChanges({
		displayMessages,
		enabled: composerMode === 'agent' || composerMode === 'team',
		t,
		git: { gitStatusOk, gitChangedPaths, diffPreviews },
		snapshotPaths,
		dismissedFiles,
	});

	const isEditorRail = layout === 'editor-rail';
	// info 底部「审阅改动」汇总卡显隐：默认隐藏；仅控制该汇总卡，不影响按轮改动条与消息内操作内容
	const [reviewChangesVisible, setReviewChangesVisible] = useState(false);
	// 展开的折叠条轮 id 集合（受控展开；↗ 入口与 ⌄ 切换复用同一状态）
	const [expandedTurnIds, setExpandedTurnIds] = useState<Set<string>>(new Set());
	// 待审补丁折叠条展开态（默认展开，便于逐项审阅/应用）
	const [reviewBarExpanded, setReviewBarExpanded] = useState(true);
	// 撤销失败提示归属的轮 id（提示条只显示在对应折叠条上）
	const [turnNoticeSourceId, setTurnNoticeSourceId] = useState<string | null>(null);
	// info 面板内模型浮层：仅宿主传入 onModelChange 时接管（IDE 有全局浮层，不传保持原逻辑）
	const modelPickerEnabled = typeof onModelChange === 'function';
	// info 当前模型胶囊所在输入槽位（hero/bottom/inline）
	const [modelPickerAnchorSlot, setModelPickerAnchorSlot] = useState<ComposerAnchorSlot>('bottom');
	/** 记录模型胶囊槽位：面板接管浮层时需要定位对应锚点 */
	const handleModelPickerAnchorSlot = useCallback((slot: ComposerAnchorSlot) => {
		setModelPickerAnchorSlot(slot);
	}, []);
	/** 关闭面板内模型浮层：复用输入区共享的受控状态 */
	const handleModelPickerClose = useCallback(() => {
		sharedComposerProps.setModelPickerOpen(false);
	}, [sharedComposerProps]);
	/** 选择模型：回写宿主后立即关闭浮层；保存中忽略重复选择 */
	const handleModelPickerSelect = useCallback(
		(modelId: string) => {
			if (sharedComposerProps.modelSaving === true) {
				return;
			}
			onModelChange?.(modelId);
			sharedComposerProps.setModelPickerOpen(false);
		},
		[onModelChange, sharedComposerProps]
	);
	// info 接管浮层时覆盖 ChatComposer 的槽位记录器；未接管时沿用宿主注入
	const modelPickerComposerProps = modelPickerEnabled
		? { setModelPickerAnchorSlot: handleModelPickerAnchorSlot }
		: null;
	// info 面板内浮层开关：宿主显式能力优先，其次读 sharedComposerProps（嵌入侧经此通道开启）
	const composerOverlaysEnabled =
		composerOverlays?.enabled ?? sharedComposerProps.composerOverlaysEnabled === true;
	// info + 菜单锚点槽位：面板接管时由 ChatComposer 上报
	const [plusMenuAnchorSlot, setPlusMenuAnchorSlot] = useState<ComposerAnchorSlot>('bottom');
	// info 浮层控制器桥：ChatComposer 的同步/键盘回调经此读取最新状态机
	const composerOverlaysApiRef = useRef<ComposerOverlaysApi | null>(null);
	// info 接管浮层时覆盖输入区同步与键盘处理；未接管时不改变 IDE 既有装配
	const composerOverlaysComposerProps = useMemo(
		() =>
			composerOverlaysEnabled
				? {
						setPlusMenuAnchorSlot,
						syncComposerOverlays: (root: HTMLElement, slot: AtComposerSlot) =>
							composerOverlaysApiRef.current?.syncComposerOverlays(root, slot),
						slashCommandKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) =>
							composerOverlaysApiRef.current?.slashCommandKeyDown(event) ?? false,
						slashConsumePendingSubmit: () =>
							composerOverlaysApiRef.current?.consumePendingCommandSubmit() ?? false,
						atMentionKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) =>
							composerOverlaysApiRef.current?.atMentionKeyDown(event) ?? false,
						urlCompletionKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) =>
							composerOverlaysApiRef.current?.urlCompletionKeyDown(event) ?? false,
					}
				: null,
		[composerOverlaysEnabled]
	);

	/** 切换折叠条展开态 */
	const toggleTurnBarExpanded = useCallback((turnId: string) => {
		setExpandedTurnIds((prev) => {
			const next = new Set(prev);
			if (next.has(turnId)) {
				next.delete(turnId);
			} else {
				next.add(turnId);
			}
			return next;
		});
	}, []);

	/** 关闭折叠条上的撤销失败提示 */
	const handleDismissTurnNotice = useCallback(() => {
		setTurnNoticeSourceId(null);
		onDismissRevertNotice();
	}, [onDismissRevertNotice]);

	/** 折叠条文件点击分流：editor-rail 在编辑器打开 diff，agent/team 打开右侧面板并定位 */
	const handleTurnOpenFile = useCallback(
		(turn: AgentTurnFileChanges, rel: string, startLine?: number, diff?: string | null) => {
			if (isEditorRail) {
				onOpenAgentConversationFile(rel, startLine, undefined, { diff, allowReviewActions: true });
				return;
			}
			onOpenAiChangesTurn(turn.turnId, rel);
		},
		[isEditorRail, onOpenAgentConversationFile, onOpenAiChangesTurn]
	);

	/** ↗ 入口分流：editor-rail 等同展开文件列表，agent/team 直接打开右侧面板 */
	const handleTurnOpenPanel = useCallback(
		(turn: AgentTurnFileChanges) => {
			if (isEditorRail) {
				toggleTurnBarExpanded(turn.turnId);
				return;
			}
			onOpenAiChangesTurn(turn.turnId);
		},
		[isEditorRail, toggleTurnBarExpanded, onOpenAiChangesTurn]
	);

	/** 轮级批量撤销：记录提示归属轮后交由宿主批量执行 */
	const handleTurnRevertFiles = useCallback(
		(turn: AgentTurnFileChanges) => {
			setTurnNoticeSourceId(turn.turnId);
			void onRevertTurnEdits(turn.changes.map((f) => f.path));
		},
		[onRevertTurnEdits]
	);

	/**
	 * 同线程切换 agent/team/plan 等模式时，消息轨道的 DOM 结构和高度预算都会变化。
	 * render key 必须带上 mode，才能让行高缓存、切片起点、sticky/spacer 一起重建。
	 */
	const conversationRenderKey = buildConversationRenderKey(messagesThreadId, composerMode);
	// info 消息朗读播放态：切换会话或卸载面板时自动停止，避免串音
	const speechPlayback = useSpeechPlayback(messagesThreadId);
	// info 切换会话/线程时重置审阅改动显隐（新会话默认不展示，符合会话级开关语义）
	useEffect(() => {
		setReviewChangesVisible(false);
	}, [messagesThreadId]);
	/** 切换当前会话的审阅改动显隐（再次点击即关闭） */
	const handleToggleReviewChanges = useCallback(() => {
		setReviewChangesVisible((prev) => !prev);
	}, []);
	/** 上一轮等待态：用于识别「语音发起轮」的回复完成时刻 */
	const prevAwaitingReplyRef = useRef(awaitingReply);
	// info 语音发起的轮次结束：消费标记并自动朗读最新助手回复（单次只读一遍）
	useEffect(() => {
		const wasAwaiting = prevAwaitingReplyRef.current;
		prevAwaitingReplyRef.current = awaitingReply;
		if (!wasAwaiting || awaitingReply) {
			return;
		}
		if (!consumeVoiceTurnPending()) {
			return;
		}
		// info 只朗读本轮用户消息之后的助手回复，避免回落朗读历史消息
		const replyIndex = lastAssistantInLatestTurnIndex;
		const message = replyIndex >= 0 ? displayMessages[replyIndex] : undefined;
		const content = message?.content?.trim() ?? '';
		if (!content) {
			return;
		}
		const speakKey = `speak-${conversationRenderKey}-${replyIndex}`;
		void speechPlayback.toggle(speakKey, content);
	}, [
		awaitingReply,
		lastAssistantInLatestTurnIndex,
		displayMessages,
		conversationRenderKey,
		speechPlayback,
	]);
	/** 停止朗读入口镜像（新语音开始时由输入区触发） */
	const stopSpeechRef = useRef(speechPlayback.stop);
	stopSpeechRef.current = speechPlayback.stop;
	useEffect(
		() =>
			onVoicePlaybackStopRequested(() => {
				void stopSpeechRef.current();
			}),
		[],
	);
	const dropDepthRef = useRef(0);
	const [chatPanelFileDragOver, setChatPanelFileDragOver] = useState(false);
	const [bottomTodoCollapsed, setBottomTodoCollapsed] = useState(true);
	/**
	 * 实时贴底状态用 ref 维护即可——不需要触发 AgentChatPanel 重渲染，仅在「即将展开」
	 * 那一瞬间被读取一次，用来锁定本次展开使用的 layoutMode。
	 */
	const bottomTodoAtBottomRef = useRef(true);
	/**
	 * 展开态锁定的布局模式：
	 * - 展开瞬间根据 `bottomTodoAtBottomRef` 决定值（'pushup' / 'overlay'），并固定到折叠为止；
	 * - 折叠时清空，下次展开重新评估。
	 *
	 * 这样消除了「展开后用户上下滚动导致 list 在 pushup ↔ overlay 之间反复切换」的跳动问题。
	 */
	const [bottomTodoLockedMode, setBottomTodoLockedMode] =
		useState<BottomTodoLayoutMode | null>(null);
	const bottomTodoCollapsedRef = useRef(true);
	bottomTodoCollapsedRef.current = bottomTodoCollapsed;

	useLayoutEffect(() => {
		bottomTodoAtBottomRef.current = true;
	}, [conversationRenderKey]);

	/**
	 * 把面板「展开 + 锁定 layoutMode」的逻辑抽出来，自动展开和用户手动展开都走这一条路径。
	 * pushup 模式下 commandStack 会变高、messages flex 区会缩小，需要等下一帧立即贴底，
	 * 避免底部消息被新出现的 list 顶出可视范围。
	 */
	const expandBottomTodoLocked = useCallback(
		(manual = false) => {
			const nextMode: BottomTodoLayoutMode = bottomTodoAtBottomRef.current
				? 'pushup'
				: 'overlay';
			setBottomTodoCollapsed(false);
			setBottomTodoLockedMode(nextMode);
			if (nextMode === 'pushup') {
				window.requestAnimationFrame(() => {
					// info 仅用户主动展开属手动行为，不受自动滚动开关限制；自动展开仍受开关约束
					scrollMessagesToBottom('auto', manual ? { manual: true } : undefined);
				});
			}
		},
		[scrollMessagesToBottom]
	);

	const toggleBottomTodoCollapsed = useCallback(() => {
		if (bottomTodoCollapsedRef.current) {
			expandBottomTodoLocked(true);
		} else {
			setBottomTodoCollapsed(true);
			setBottomTodoLockedMode(null);
		}
	}, [expandBottomTodoLocked]);

	/**
	 * 底部待发送队列面板：合并队列数据（usePendingQueue）与折叠/展开/退场状态机。
	 * 与 TODO 面板共享贴底 ref，切换会话时按 conversationRenderKey 复位展开态。
	 */
	/** 主输入框片段实时读取 ref（队列合并/回填按需取值，不随打字重渲染） */
	const composerSegmentsRefLive = useMemo<RefObject<ComposerSegment[]>>(
		() => ({
			get current() {
				return scopedComposer.getMain();
			},
		}),
		[scopedComposer]
	);
	const bottomQueuePanel = useBottomQueuePanel({
		shell: appShell,
		threadId: currentId,
		atBottomRef: bottomTodoAtBottomRef,
		scrollMessagesToBottom,
		conversationRenderKey,
		// info 片段经 store 按需读取：面板不因打字重渲染
		composerSegmentsRef: composerSegmentsRefLive,
		setComposerSegments: scopedComposer.setMain,
		// info 队列操作失败反馈：失败不再静默（用户点「终止并发送」无反应时会看到原因）
		onFeedback: onQueueActionFeedback,
	});

	/**
	 * 「全局最新 TODO」：流式中以 live blocks 为准；否则反向遍历 displayMessages
	 * 取最近一条 assistant 中的 TodoWrite 快照。
	 */
	const bottomTodos = useMemo<AgentTodoItem[]>(() => {
		if (liveAssistantTodos.length > 0) {
			return liveAssistantTodos;
		}
		for (let i = displayMessages.length - 1; i >= 0; i--) {
			const m = displayMessages[i];
			if (!m || m.role !== 'assistant') continue;
			if (typeof m.content !== 'string' || m.content.length === 0) continue;
			const todos = extractLastTodosFromContent(m.content);
			if (todos && todos.length > 0) {
				return todos;
			}
		}
		return [];
	}, [liveAssistantTodos, displayMessages]);

	/**
	 * 是否正挂起等待用户交互：模型此刻已停手，任务进度不会再自行推进。
	 * 覆盖四类交互门（计划提问 / 用户输入 / 工具审批 / 错误上限）与向导表单。
	 */
	const awaitingUserAction = Boolean(
		planQuestion ||
			userInputRequest ||
			toolApprovalRequest ||
			mistakeLimitRequest ||
			wizardPending
	);

	/**
	 * 显示门控：底部 TODO 面板仅在「回合进行中 + 列表非空 + 未挂起用户交互 + 仍有未完成项」时显示。
	 *
	 * 只看 `awaitingReply` 会出现「任务早已做完、面板却长期不退场」：
	 *  1. 全部任务 completed 后模型仍在同一回合内继续输出或调用工具，回合尚未收到 done；
	 *  2. 模型调用交互门后主进程挂起等用户，回合不会结束，最后一次 TodoWrite 快照就此定格，
	 *     表现为最后一项一直转圈。
	 * 判定规则收敛在 shouldShowBottomTodoPanel（纯函数，含单测）。
	 *
	 * 用户暂停（Stop）后 partial assistant 仍会持久化进 `persistedMessages`，
	 * 其中 TodoWrite 的 tool_call 不会被清掉；回合结束后 `awaitingReply=false` 同样不再显示，
	 * 切换旧会话翻历史时也不会浮上来打扰用户。
	 */
	const shouldShowBottomTodos = shouldShowBottomTodoPanel({
		awaitingReply,
		todos: bottomTodos,
		awaitingUserAction,
	});

	/**
	 * 渲染层做延迟卸载：`shouldShowBottomTodos` 由 true → false 时先标记 leaving，
	 * 让退场动画跑完再真正 unmount，避免「啪一下消失」的硬切。
	 */
	const [renderedBottomTodos, setRenderedBottomTodos] = useState<AgentTodoItem[]>([]);
	const [bottomTodoLeaving, setBottomTodoLeaving] = useState(false);
	const bottomTodoLeaveTimerRef = useRef<number | null>(null);
	useEffect(() => {
		if (shouldShowBottomTodos) {
			if (bottomTodoLeaveTimerRef.current !== null) {
				window.clearTimeout(bottomTodoLeaveTimerRef.current);
				bottomTodoLeaveTimerRef.current = null;
			}
			setRenderedBottomTodos(bottomTodos);
			setBottomTodoLeaving(false);
			return;
		}
		if (renderedBottomTodos.length > 0 && !bottomTodoLeaving) {
			setBottomTodoLeaving(true);
			bottomTodoLeaveTimerRef.current = window.setTimeout(() => {
				setRenderedBottomTodos([]);
				setBottomTodoLeaving(false);
				bottomTodoLeaveTimerRef.current = null;
			}, 240);
		}
	}, [shouldShowBottomTodos, bottomTodos, renderedBottomTodos.length, bottomTodoLeaving]);
	useEffect(() => {
		return () => {
			if (bottomTodoLeaveTimerRef.current !== null) {
				window.clearTimeout(bottomTodoLeaveTimerRef.current);
			}
		};
	}, []);

	/**
	 * 自动展开策略——只在以下「首次出现」边沿触发，平时尊重用户折叠状态：
	 *  1. 同一会话内 TODO 由「未显示」变「显示」（agent 新一轮第一次调用 TodoWrite）；
	 *  2. 切换会话且新会话当下就处于「正在显示 TODO」状态（包含首次 mount）；
	 *  3. TODO 不再显示 → 折叠 + 解锁 layoutMode，下次出现重新评估。
	 */
	const prevShownRef = useRef(false);
	const prevConvRenderKeyRef = useRef<string | null>(null);
	useEffect(() => {
		const wasShown = prevShownRef.current;
		const convChanged = prevConvRenderKeyRef.current !== conversationRenderKey;
		prevShownRef.current = shouldShowBottomTodos;
		prevConvRenderKeyRef.current = conversationRenderKey;
		if (shouldShowBottomTodos && (!wasShown || convChanged)) {
			expandBottomTodoLocked();
		} else if (!shouldShowBottomTodos) {
			setBottomTodoCollapsed(true);
			setBottomTodoLockedMode(null);
		}
	}, [shouldShowBottomTodos, conversationRenderKey, expandBottomTodoLocked]);
	const trackGapPx = isEditorRail ? 20 : 22;
	const messageRowHeightsRef = useRef<Map<number, number>>(new Map());
	/**
	 * 「过程区」独立行（preflight row）高度缓存：key 为它附属的 assistant 消息 index。
	 * 仅用于向上懒加载时的高度预算估算，不参与 turn sticky 归属判断。
	 */
	const preflightRowHeightsRef = useRef<Map<number, number>>(new Map());
	const renderRowsRef = useRef<ChatRenderRow[]>([]);
	/**
	 * 首帧高度预算起点：与会话/消息长度绑定，
	 * 切换会话时直接用于同步重置窗口，避免先挂载整段历史再收缩。
	 */
	const heightBudgetStartIndex = useMemo(
		() =>
			startIndexForHeightBudget(
				displayMessages.length,
				resolveHeightBudgetGuessPx(),
				() => ESTIMATED_MESSAGE_ROW_PX,
				trackGapPx
			),
		[displayMessages.length, trackGapPx]
	);
	/**
	 * 窗口起点状态与会话键绑定：切换会话时在渲染期同步重置，
	 * 首帧只挂载预算内切片，不再经历「全量挂载一帧」。
	 */
	const [messageWindowState, setMessageWindowState] = useState<{ key: string; start: number }>(
		() => ({ key: conversationRenderKey, start: heightBudgetStartIndex })
	);
	if (messageWindowState.key !== conversationRenderKey) {
		setMessageWindowState({ key: conversationRenderKey, start: heightBudgetStartIndex });
	}
	const messageStartIndex =
		messageWindowState.key === conversationRenderKey
			? messageWindowState.start
			: heightBudgetStartIndex;
	/** 窗口起点更新：函数式更新作用于当前会话，避免状态串会话 */
	const setMessageStartIndex = useCallback<Dispatch<SetStateAction<number>>>((action) => {
		setMessageWindowState((prev) => {
			const nextStart =
				typeof action === 'function'
					? (action as (start: number) => number)(prev.start)
					: action;
			return prev.start === nextStart ? prev : { key: prev.key, start: nextStart };
		});
	}, []);
	const [activeTurnSpacerPx, setActiveTurnSpacerPx] = useState(0);
	/** 当前打开会话信息的消息键（同一时刻只允许一个浮层） */
	const [sessionInfoOpenKey, setSessionInfoOpenKey] = useState<string | null>(null);
	const [stickyUserIndex, setStickyUserIndex] = useState<number | null>(null);
	const [stickyUserTopPx, setStickyUserTopPx] = useState(0);
	const [layoutMeasureVersion, setLayoutMeasureVersion] = useState(0);
	const messagesTopSentinelRef = useRef<HTMLDivElement | null>(null);
	/** 待补偿滚动：切片变动前后记录 scrollHeight；pinBottom 时贴底语义直接重锚定而非保像素位置 */
	const pendingPrependScrollRef = useRef<{ prevScrollHeight: number; pinBottom?: boolean } | null>(
		null
	);
	/** 时间轴跳转目标：目标行未渲染时先扩片，渲染后由布局效应消费定位 */
	const pendingJumpIndexRef = useRef<number | null>(null);
	const prevDisplayMessagesLenRef = useRef(displayMessages.length);
	const prevConversationForLenRef = useRef<string | null>(null);
	const lastLayoutMeasureSigRef = useRef('');
	/** 上次贴底回收时间戳：冷却期内不再回收，避免与向上扩片形成 trim↔expand 振铃 */
	const lastTrimAtRef = useRef(0);
	const layoutMeasureSettleTimerRef = useRef<number | null>(null);
	const pinnedToBottomRef = useRef(true);

	const getRowHeightForBudget = useCallback(
		(i: number) => messageRowHeightsRef.current.get(i) ?? ESTIMATED_MESSAGE_ROW_PX,
		[]
	);

	const len = displayMessages.length;
	const allHistoryRendered = messageStartIndex <= 0;
	const latestTurnStartUserIndex = useMemo(
		() => findLatestTurnStartUserIndex(displayMessages, composerMode, hasTeamSupplementalRows),
		[displayMessages, composerMode, hasTeamSupplementalRows]
	);
	const latestTurnSpacerEnabled = useMemo(
		() => shouldEnableLatestTurnSpacer(composerMode),
		[composerMode]
	);
	const effectiveActiveTurnSpacerPx = latestTurnSpacerEnabled ? activeTurnSpacerPx : 0;
	const lastDisplayedMessage = len > 0 ? displayMessages[len - 1] : undefined;
	const lastMessageLayoutSig = useMemo(
		() =>
			len === 0
				? '0'
				: `${lastDisplayedMessage?.role ?? ''}:${(lastDisplayedMessage?.content ?? '').length}:${hasLiveTail ? 'live' : 'idle'}`,
		[len, lastDisplayedMessage?.role, lastDisplayedMessage?.content, hasLiveTail]
	);
	const collectMeasuredTurnRows = useCallback((): MeasuredTurnFocusRow[] => {
		const viewport = messagesViewportRef.current;
		const track = messagesTrackRef.current;
		if (!viewport || !track) {
			return [];
		}
		const viewportRect = viewport.getBoundingClientRect();
		const rowsById = new Map(renderRowsRef.current.map((row) => [row.rowId, row]));
		return Array.from(
			track.querySelectorAll<HTMLElement>('.ref-msg-row-measure[data-row-id]')
		)
			.map((rowEl) => {
				const rowId = rowEl.dataset.rowId;
				const meta = rowId ? rowsById.get(rowId) : undefined;
				if (!meta) {
					return null;
				}
				/**
				 * 不能用 offsetTop：在 editor-rail 下 offsetParent 可能是外层
				 * .ref-chat-drop-zone（position:relative），不是 viewport/track，
				 * 参考系会错乱，sticky user 选中就会在滚动过程中抖动甚至闪烁。
				 */
				const rowRect = rowEl.getBoundingClientRect();
				const top = rowRect.top - viewportRect.top;
				const turnFocusFillPx = Array.from(
					rowEl.querySelectorAll<HTMLElement>('[data-turn-focus-fill-px]')
				).reduce((sum, el) => {
					const raw = el.dataset.turnFocusFillPx;
					const px = raw == null ? 0 : Number(raw);
					return sum + (Number.isFinite(px) ? Math.max(0, px) : 0);
				}, 0);
				const rawHeight = Math.max(0, Math.ceil(rowRect.height) || rowEl.offsetHeight);
				const height = Math.max(0, rawHeight - turnFocusFillPx);
				return {
					rowId: meta.rowId,
					messageIndex: meta.messageIndex,
					turnOwnerUserIndex: meta.turnOwnerUserIndex,
					isTurnStart: meta.isTurnStart,
					stickyUserIndex: meta.stickyUserIndex,
					top,
					height,
					offsetTop: Math.max(0, viewport.scrollTop + top),
				};
			})
			.filter((row): row is MeasuredTurnFocusRow => row != null);
	}, [messagesTrackRef, messagesViewportRef]);
	const notifyTeamCardLayoutChange = useCallback(() => {
		setLayoutMeasureVersion((version) => version + 1);
		scheduleMessagesScrollToBottom();
		window.requestAnimationFrame(() => {
			scheduleMessagesScrollToBottom();
			window.requestAnimationFrame(() => {
				scheduleMessagesScrollToBottom();
			});
		});
	}, [scheduleMessagesScrollToBottom]);
	const notifyPreflightLayoutChange = useCallback(() => {
		setLayoutMeasureVersion((version) => version + 1);
		if (!pinnedToBottomRef.current) {
			return;
		}
		scheduleMessagesScrollToBottom();
		window.requestAnimationFrame(() => {
			scheduleMessagesScrollToBottom();
		});
	}, [scheduleMessagesScrollToBottom]);
	const shouldInstantTogglePreflight = useCallback(() => pinnedToBottomRef.current, []);

	/**
	 * 切换对话：清空测量并按视口高度预算重算起点。
	 * 同一会话内仅列表变短时重算；变长（新消息）不缩小起点，末尾始终在切片内。
	 */
	useEffect(() => {
		const n = displayMessages.length;
		const prevConv = prevConversationForLenRef.current;
		if (prevConv !== conversationRenderKey) {
			prevConversationForLenRef.current = conversationRenderKey;
			prevDisplayMessagesLenRef.current = n;
			pendingPrependScrollRef.current = null;
			// info 会话切换：清零贴底回收冷却，避免新会话首帧因沿用旧时间戳跳过回收
			lastTrimAtRef.current = 0;
			messageRowHeightsRef.current.clear();
			preflightRowHeightsRef.current.clear();
			// info 窗口起点已由渲染期同步重置（首帧只挂载预算内切片），这里只需清理测量缓存
			return;
		}
		const prevLen = prevDisplayMessagesLenRef.current;
		if (n < prevLen) {
			setMessageStartIndex(heightBudgetStartIndex);
		}
		prevDisplayMessagesLenRef.current = n;
	}, [displayMessages.length, conversationRenderKey, heightBudgetStartIndex, setMessageStartIndex]);

	useLayoutEffect(() => {
		pendingJumpIndexRef.current = null;
		setActiveTurnSpacerPx(0);
		setSessionInfoOpenKey(null);
		setStickyUserIndex(null);
		setStickyUserTopPx(0);
	}, [conversationRenderKey]);

	useLayoutEffect(() => {
		if (!hasConversation) {
			setStickyUserTopPx((prev) => (prev === 0 ? prev : 0));
			return;
		}
		/* sticky 元素的 top 已经是相对 viewport 的 padding-box 顶部,
		   再叠加 padding-top 会把它二次下推,且 padding 任何变化都会
		   触发 sticky 落点跳动(sidebar 展开/收起时尤其明显)。
		   固定 0,让 sticky 视觉上正好停在 padding 内边沿。 */
		setStickyUserTopPx((prev) => (prev === 0 ? prev : 0));
	}, [hasConversation, conversationRenderKey, layoutMeasureVersion, messagesViewportRef]);

	/** 顶部哨兵：再往上加载约「一整屏」高的内容（按已测/估算行高累计） */
	useEffect(() => {
		if (!hasConversation || allHistoryRendered) {
			return;
		}
		const root = messagesViewportRef.current;
		const target = messagesTopSentinelRef.current;
		if (!root || !target) {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				const hit = entries.some((e) => e.isIntersecting);
				if (!hit) {
					return;
				}
				const viewport = messagesViewportRef.current;
				if (!viewport) {
					return;
				}
				if (pendingPrependScrollRef.current != null) {
					return;
				}
				const loadBudget =
					viewport.clientHeight * SCROLL_UP_LOAD_VIEWPORT_MULT + SCROLL_UP_LOAD_EXTRA_PX;
				pendingPrependScrollRef.current = { prevScrollHeight: viewport.scrollHeight };
				setMessageStartIndex((s) =>
					expandStartIndexByPixelBudget(s, loadBudget, getRowHeightForBudget, trackGapPx)
				);
			},
			{ root, rootMargin: '200px 0px 0px 0px', threshold: 0 }
		);
		observer.observe(target);
		return () => observer.disconnect();
	}, [
		hasConversation,
		allHistoryRendered,
		displayMessages.length,
		conversationRenderKey,
		getRowHeightForBudget,
		trackGapPx,
		messagesViewportRef,
		setMessageStartIndex,
	]);

	useLayoutEffect(() => {
		const pending = pendingPrependScrollRef.current;
		if (!pending) {
			return;
		}
		const viewport = messagesViewportRef.current;
		if (!viewport) {
			pendingPrependScrollRef.current = null;
			return;
		}
		const delta = viewport.scrollHeight - pending.prevScrollHeight;
		pendingPrependScrollRef.current = null;
		if (pending.pinBottom && autoScrollEnabled) {
			// info 贴底语义：切片回收/扩片后直接锚定新底，避免塌缩轨道把视口甩回历史 widget 行
			// info 直接写 scrollTop 未走追底循环守卫链路：先登记程序化，防止写入被打成用户滚动丢失贴底
			registerProgrammaticBottomScrollWrite?.();
			viewport.scrollTop = viewport.scrollHeight - viewport.clientHeight;
			return;
		}
		if (delta !== 0) {
			viewport.scrollTop += delta;
		}
	}, [
		messageStartIndex,
		displayMessages.length,
		messagesViewportRef,
		registerProgrammaticBottomScrollWrite,
		autoScrollEnabled,
	]);

	/** 将消息行滚动至视口顶部（锚点与 sticky 用户气泡相同，扣除视口 padding-top） */
	const scrollToMessageRow = useCallback((viewport: HTMLDivElement, row: HTMLElement) => {
		const viewportStyle = window.getComputedStyle(viewport);
		const topPadding = Number.parseFloat(viewportStyle.paddingTop || '0') || 0;
		const viewportRect = viewport.getBoundingClientRect();
		const rowRect = row.getBoundingClientRect();
		const delta = rowRect.top - viewportRect.top - topPadding;
		if (delta !== 0) {
			viewport.scrollTop += delta;
		}
	}, []);

	/** 时间轴点击跳转：目标行已渲染时直接定位；未渲染时先扩片再由下方布局效应定位 */
	const jumpToUserTurn = useCallback(
		(messageIndex: number) => {
			const viewport = messagesViewportRef.current;
			if (!viewport) {
				return;
			}
			const row = viewport.querySelector<HTMLElement>(
				`.ref-msg-row-measure[data-msg-index="${messageIndex}"]`
			);
			if (row) {
				scrollToMessageRow(viewport, row);
				return;
			}
			pendingJumpIndexRef.current = messageIndex;
			// 复用向上扩片的位置保持机制，避免扩片瞬间视口跳动
			pendingPrependScrollRef.current = { prevScrollHeight: viewport.scrollHeight };
			setMessageStartIndex((start) => Math.min(start, Math.max(0, messageIndex)));
		},
		[messagesViewportRef, scrollToMessageRow, setMessageStartIndex]
	);

	/** 时间轴跳转：扩片渲染完成后定位到目标用户轮（在 prepend 位置保持效应之后执行） */
	useLayoutEffect(() => {
		const targetIndex = pendingJumpIndexRef.current;
		if (targetIndex == null) {
			return;
		}
		const viewport = messagesViewportRef.current;
		if (!viewport) {
			return;
		}
		const row = viewport.querySelector<HTMLElement>(
			`.ref-msg-row-measure[data-msg-index="${targetIndex}"]`
		);
		if (!row) {
			// 历史已全部渲染仍找不到目标行（会话数据已变化）：丢弃残留目标，防止后续误跳
			if (allHistoryRendered) {
				pendingJumpIndexRef.current = null;
			}
			return;
		}
		pendingJumpIndexRef.current = null;
		scrollToMessageRow(viewport, row);
	}, [
		messageStartIndex,
		displayMessages.length,
		allHistoryRendered,
		messagesViewportRef,
		scrollToMessageRow,
	]);

	/**
	 * 最新轮补高的禁用分支复位：补高计算已合并进 syncTurnMeasurements（节流调度），
	 * 这里只保留「禁用条件成立时立即归零」的即时路径。
	 */
	useLayoutEffect(() => {
		if (
			!hasConversation ||
			!latestTurnSpacerEnabled ||
			latestTurnStartUserIndex == null ||
			shouldUseStableTeamLiveLayout
		) {
			setActiveTurnSpacerPx((prev) => (prev === 0 ? prev : 0));
		}
	}, [
		hasConversation,
		latestTurnSpacerEnabled,
		latestTurnStartUserIndex,
		shouldUseStableTeamLiveLayout,
		conversationRenderKey,
	]);

	/**
	 * user 图片 chip / 窗口宽度 / 字体加载等都会改变 user row 的真实高度，
	 * 但这些变化未必伴随 messages.length 或 content.length 变化。
	 * 这里单独订阅 viewport + track 的布局尺寸，在轨道重新排版后触发一次高度重测与 spacer 重算。
	 */
	useEffect(() => {
		if (!hasConversation) {
			lastLayoutMeasureSigRef.current = '';
			if (layoutMeasureSettleTimerRef.current !== null) {
				window.clearTimeout(layoutMeasureSettleTimerRef.current);
				layoutMeasureSettleTimerRef.current = null;
			}
			return;
		}
		const viewport = messagesViewportRef.current;
		const track = messagesTrackRef.current;
		if (!viewport || !track) {
			return;
		}
		let rafId = 0;
		let lastCommittedAt = 0;
		const flush = () => {
			rafId = 0;
			const nextSig = [
				viewport.clientWidth,
				viewport.clientHeight,
				track.clientWidth,
				track.scrollHeight,
			].join(':');
			if (nextSig === lastLayoutMeasureSigRef.current) {
				return;
			}
			lastLayoutMeasureSigRef.current = nextSig;
			const now = performance.now();
			if (now - lastCommittedAt >= 120) {
				lastCommittedAt = now;
				setLayoutMeasureVersion((v) => v + 1);
			}
			if (layoutMeasureSettleTimerRef.current !== null) {
				window.clearTimeout(layoutMeasureSettleTimerRef.current);
			}
			layoutMeasureSettleTimerRef.current = window.setTimeout(() => {
				layoutMeasureSettleTimerRef.current = null;
				lastCommittedAt = performance.now();
				setLayoutMeasureVersion((v) => v + 1);
			}, 140);
		};
		const schedule = () => {
			if (rafId !== 0) {
				return;
			}
			rafId = window.requestAnimationFrame(flush);
		};
		schedule();
		const resizeObserver = new ResizeObserver(schedule);
		resizeObserver.observe(viewport);
		resizeObserver.observe(track);
		return () => {
			resizeObserver.disconnect();
			if (rafId !== 0) {
				window.cancelAnimationFrame(rafId);
			}
			if (layoutMeasureSettleTimerRef.current !== null) {
				window.clearTimeout(layoutMeasureSettleTimerRef.current);
				layoutMeasureSettleTimerRef.current = null;
			}
		};
	}, [hasConversation, conversationRenderKey, messagesViewportRef, messagesTrackRef]);

	/**
	 * 监听 preflight shell 的 CSS transition 结束，立即触发 spacer 重算。
	 */
	useEffect(() => {
		if (!hasConversation) return;
		const track = messagesTrackRef.current;
		if (!track) return;
		const onTransitionEnd = (e: TransitionEvent) => {
			const target = e.target;
			if (!(target instanceof HTMLElement)) return;
			if (!target.closest('.ref-preflight-shell-collapse')) return;
			if (e.propertyName !== 'max-height') return;
			setLayoutMeasureVersion((v) => v + 1);
		};
		track.addEventListener('transitionend', onTransitionEnd);
		return () => track.removeEventListener('transitionend', onTransitionEnd);
	}, [hasConversation, conversationRenderKey, setLayoutMeasureVersion, messagesTrackRef]);

	/**
	 * 合并测量：行高缓存 + 高度预算扩片 + sticky 同步 + 最新轮补高，共享一次 collectMeasuredTurnRows。
	 * 流式期间 lastMessageLayoutSig 每个 token 变化，原先 sticky/补高两条链路各自 O(N) 测量，
	 * 合并后每轮调度只测一次；数据驱动的重入再经 scheduleTurnMeasureSync 按 120ms 节流。
	 */
	const syncTurnMeasurementsRef = useRef<() => void>(() => {});
	syncTurnMeasurementsRef.current = () => {
		if (shouldUseStableTeamLiveLayout) {
			setStickyUserIndex((prev) => (prev == null ? prev : null));
			setActiveTurnSpacerPx((prev) => (prev === 0 ? prev : 0));
			return;
		}
		const viewport = messagesViewportRef.current;
		const track = messagesTrackRef.current;
		if (!viewport || !track) {
			return;
		}
		// —— 行高缓存（含过程区行）：向上懒加载高度预算的数据源 ——
		const wraps = track.querySelectorAll<HTMLElement>('.ref-msg-row-measure[data-msg-index]');
		for (const el of wraps) {
			const raw = el.dataset.msgIndex;
			if (!raw) {
				continue;
			}
			const idx = Number(raw);
			if (!Number.isFinite(idx)) {
				continue;
			}
			const h = el.offsetHeight;
			if (h > 0) {
				messageRowHeightsRef.current.set(idx, h);
			}
		}
		const preflightRows = track.querySelectorAll<HTMLElement>(
			'.ref-msg-preflight-row[data-preflight-for]'
		);
		for (const el of preflightRows) {
			const raw = el.dataset.preflightFor;
			if (!raw) continue;
			const idx = Number(raw);
			if (!Number.isFinite(idx)) continue;
			const h = el.offsetHeight;
			if (h > 0) {
				preflightRowHeightsRef.current.set(idx, h);
			}
		}
		// —— 高度预算：轨道不足两屏时向上扩大切片 ——
		const budgetTarget =
			viewport.clientHeight * HEIGHT_BUDGET_VIEWPORT_MULT + HEIGHT_BUDGET_OVERSCAN_PX;
		if (messageStartIndex > 0 && track.scrollHeight < budgetTarget) {
			const deficit = budgetTarget - track.scrollHeight;
			if (deficit > 0) {
				const newStart = expandStartIndexByPixelBudget(
					messageStartIndex,
					deficit,
					getRowHeightForBudget,
					trackGapPx
				);
				if (newStart < messageStartIndex) {
					pendingPrependScrollRef.current = {
						prevScrollHeight: viewport.scrollHeight,
						pinBottom: pinnedToBottomRef.current,
					};
					setMessageStartIndex(newStart);
				}
			}
		}
		// —— sticky 同步 ——
		const distFromBottom = Math.max(
			0,
			viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
		);
		const isAtBottom =
			distFromBottom <= 16 || viewport.scrollHeight <= viewport.clientHeight + 16;
		bottomTodoAtBottomRef.current = isAtBottom;
		pinnedToBottomRef.current = isAtBottom;
		/**
		 * 贴底时回收顶部多余挂载行：限制同时挂载的 DOM 行数与内容高度。
		 * 仅在真正贴底时执行——上方内容都在视口之外，浏览器会把 scrollTop 夹回底部，
		 * 不改变用户可见内容；跳转定位进行中跳过，避免把目标行回收掉。
		 */
		if (isAtBottom && pendingJumpIndexRef.current == null) {
			// info 冷却期内不做回收：widget iframe 高度过渡会污染行高缓存，重复回收易引发 trim↔expand 振铃
			if (performance.now() - lastTrimAtRef.current >= TRIM_COOLDOWN_MS) {
				const trimmedStart = resolveTrimmedWindowStart({
					startIndex: messageStartIndex,
					length: displayMessages.length,
					viewportHeight: viewport.clientHeight,
					getRowHeight: getRowHeightForBudget,
					gapPx: trackGapPx,
					renderedContentPx: track.scrollHeight,
					// info 回收后保留内容不得低于向上扩片预算，否则扩片立刻把行加回来
					minKeptContentPx: budgetTarget,
				});
				if (trimmedStart > messageStartIndex) {
					lastTrimAtRef.current = performance.now();
					pendingPrependScrollRef.current = {
						prevScrollHeight: viewport.scrollHeight,
						pinBottom: true,
					};
					setMessageStartIndex(trimmedStart);
				}
			}
		}
		const renderedRows = collectMeasuredTurnRows();
		const nextStickyIndex = findStickyUserIndexForViewport({
			renderedRows,
			stickyTopPx: stickyUserTopPx,
			latestTurnStartUserIndex,
			latestTurnSpacerPx: effectiveActiveTurnSpacerPx,
		});
		const shouldSuppressPinnedTeamSticky =
			composerMode === 'team' &&
			isAtBottom &&
			effectiveActiveTurnSpacerPx > 0 &&
			nextStickyIndex === latestTurnStartUserIndex;
		const resolvedStickyIndex = resolveStickyUserIndex(
			shouldSuppressPinnedTeamSticky ? null : nextStickyIndex
		);
		setStickyUserIndex((prev) => (prev === resolvedStickyIndex ? prev : resolvedStickyIndex));
		// —— 最新轮补高 ——
		if (!latestTurnSpacerEnabled || latestTurnStartUserIndex == null) {
			return;
		}
		const viewportStyle = window.getComputedStyle(viewport);
		const topPadding = Number.parseFloat(viewportStyle.paddingTop || '0') || 0;
		const bottomPadding = Number.parseFloat(viewportStyle.paddingBottom || '0') || 0;
		const baseSpacer = computeTurnSectionSpacerPx({
			viewportHeight: viewport.clientHeight,
			topPadding,
			bottomPadding,
			stickyTopPx: stickyUserTopPx,
			renderedRows,
			activeTurnStartUserIndex: latestTurnStartUserIndex,
		});
		const nextSpacer = Math.max(0, baseSpacer);
		setActiveTurnSpacerPx((prev) => (Math.abs(prev - nextSpacer) <= 1 ? prev : nextSpacer));
	};

	/** 测量调度节流：数据驱动的重入（流式每 token / 布局测量版本变化）按 120ms 引导 + 尾随合并 */
	const turnMeasureThrottleRef = useRef<{ lastAt: number; timer: number | null }>({
		lastAt: 0,
		timer: null,
	});
	const scheduleTurnMeasureSync = useCallback(() => {
		const throttle = turnMeasureThrottleRef.current;
		const run = () => {
			if (throttle.timer !== null) {
				window.clearTimeout(throttle.timer);
				throttle.timer = null;
			}
			throttle.lastAt = performance.now();
			syncTurnMeasurementsRef.current();
		};
		const elapsed = performance.now() - throttle.lastAt;
		if (elapsed >= 120) {
			run();
			return;
		}
		if (throttle.timer === null) {
			throttle.timer = window.setTimeout(run, 120 - elapsed);
		}
	}, []);

	useEffect(() => {
		const throttle = turnMeasureThrottleRef.current;
		return () => {
			if (throttle.timer !== null) {
				window.clearTimeout(throttle.timer);
				throttle.timer = null;
			}
		};
	}, []);

	/**
	 * 测量行高与高度预算：重活合并进 syncTurnMeasurements（经 120ms 节流调度），
	 * 此效应仅保留触发条件；流式每 token 变化不再逐条全量测量。
	 */
	useLayoutEffect(() => {
		if (!hasConversation || len === 0) {
			return;
		}
		scheduleTurnMeasureSync();
	}, [
		hasConversation,
		len,
		messageStartIndex,
		lastMessageLayoutSig,
		layoutMeasureVersion,
		conversationRenderKey,
		scheduleTurnMeasureSync,
	]);

	useLayoutEffect(() => {
		if (!hasConversation) {
			setStickyUserIndex((prev) => (prev == null ? prev : null));
			return;
		}
		const viewport = messagesViewportRef.current;
		const track = messagesTrackRef.current;
		if (!viewport || !track) {
			return;
		}
		let rafId = 0;
		const scheduleImmediate = () => {
			if (rafId !== 0) {
				return;
			}
			rafId = window.requestAnimationFrame(() => {
				rafId = 0;
				// info 滚动/视口缩放路径即时合并测量（不走节流）：sticky 候选需要跟手
				syncTurnMeasurementsRef.current();
			});
		};
		scheduleImmediate();
		viewport.addEventListener('scroll', scheduleImmediate, { passive: true });
		// info 视口尺寸变化（窗口缩放/底部面板推挤）即时测量
		const viewportResizeObserver = new ResizeObserver(scheduleImmediate);
		viewportResizeObserver.observe(viewport);
		// info 轨道高度随流式 chunk 增长：改走 120ms 节流，避免每个 token 全量测量
		const trackResizeObserver = new ResizeObserver(() => scheduleTurnMeasureSync());
		trackResizeObserver.observe(track);
		return () => {
			viewport.removeEventListener('scroll', scheduleImmediate);
			viewportResizeObserver.disconnect();
			trackResizeObserver.disconnect();
			if (rafId !== 0) {
				window.cancelAnimationFrame(rafId);
			}
		};
	}, [
		hasConversation,
		conversationRenderKey,
		messagesViewportRef,
		messagesTrackRef,
		scheduleTurnMeasureSync,
	]);

	/**
	 * 数据/布局变化时主动触发一次合并测量（含 sticky 与最新轮补高）。
	 * 注意：activeTurnSpacerPx 相关重算在这里经 120ms 节流——流式每 token 都会改变
	 * lastMessageLayoutSig，原先每 token 两条 O(N) DOM 测量链是长会话掉帧的主因。
	 */
	useLayoutEffect(() => {
		if (!hasConversation) {
			return;
		}
		scheduleTurnMeasureSync();
	}, [
		hasConversation,
		lastMessageLayoutSig,
		effectiveActiveTurnSpacerPx,
		stickyUserTopPx,
		latestTurnStartUserIndex,
		messageStartIndex,
		shouldUseStableTeamLiveLayout,
		scheduleTurnMeasureSync,
	]);

	/**
	 * 实时跟踪消息列表是否「贴底」——结果写入 `bottomTodoAtBottomRef`，仅供下次「展开 TODO」
	 * 那一瞬间读取，用来锁定 layoutMode；故意不用 state，避免每次滚动触发 AgentChatPanel 重渲染。
	 */
	useEffect(() => {
		if (!hasConversation) {
			bottomTodoAtBottomRef.current = true;
			return;
		}
		const viewport = messagesViewportRef.current;
		const track = messagesTrackRef.current;
		if (!viewport) {
			return;
		}
		let rafId = 0;
		const update = () => {
			rafId = 0;
			const dist = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
			const isAtBottom = dist <= 16 || viewport.scrollHeight <= viewport.clientHeight + 16;
			bottomTodoAtBottomRef.current = isAtBottom;
			pinnedToBottomRef.current = isAtBottom;
		};
		const schedule = () => {
			if (rafId !== 0) return;
			rafId = window.requestAnimationFrame(update);
		};
		schedule();
		viewport.addEventListener('scroll', schedule, { passive: true });
		const ro = new ResizeObserver(schedule);
		ro.observe(viewport);
		if (track) ro.observe(track);
		return () => {
			viewport.removeEventListener('scroll', schedule);
			ro.disconnect();
			if (rafId !== 0) window.cancelAnimationFrame(rafId);
		};
	}, [hasConversation, conversationRenderKey, messagesViewportRef, messagesTrackRef]);

	/**
	 * Team 时间线（plan proposal / revision / 角色卡 / leader workflow）并不完全依赖
	 * `displayMessages.length` 驱动。像方案评审卡这类大容器首次插入时，仍需要显式补一次
	 * “follow output” 调度，才能稳住自动置底。
	 */
	useLayoutEffect(() => {
		if (
			!hasConversation ||
			composerMode !== 'team' ||
			!teamSession ||
			teamLiveReplyMeta.isLive
		) {
			return;
		}
		scheduleMessagesScrollToBottom();
		let raf2 = 0;
		const raf1 = window.requestAnimationFrame(() => {
			scheduleMessagesScrollToBottom();
			raf2 = window.requestAnimationFrame(() => {
				scheduleMessagesScrollToBottom();
			});
		});
		return () => {
			window.cancelAnimationFrame(raf1);
			if (raf2 !== 0) {
				window.cancelAnimationFrame(raf2);
			}
		};
	}, [
		hasConversation,
		composerMode,
		teamSession,
		conversationRenderKey,
		teamConversationTimeline?.entries,
		shouldRenderCurrentTeamLeaderRow,
		teamLiveReplyMeta.isLive,
		scheduleMessagesScrollToBottom,
	]);

	/**
	 * 构造 assistant row 与 user 气泡之间的「过程区」props（live thought + 是否 streaming）。
	 * 提取为内部函数，供 messageNodeAtIndex 与构建 preflight row 时复用。
	 */
	const computeAssistantRuntime = (i: number) => {
		const m = displayMessages[i]!;
		// info live 尾部存在时，最后一条历史消息并非「正在流式的末条」
		const isLast = !hasLiveTail && i === displayMessages.length - 1;
		// info 历史消息不承载实时过程（live 内容由尾部组件订阅渲染）
		const agentOrPlanStreaming = false;
		// info 等后台任务标记仅对本轮末条生效；历史行恒为 false
		const awaitingAsyncWorkHere = false;
		const frozenSec =
			!awaitingReply && isLast && m.role === 'assistant' && currentId
				? thoughtSecondsByThread[currentId]
				: undefined;

		let liveThoughtMeta: ComponentProps<typeof ChatMarkdown>['liveThoughtMeta'] = null;
		if (frozenSec != null) {
			liveThoughtMeta = {
				phase: 'done',
				elapsedSeconds: frozenSec,
				tokenUsage: isLast ? lastTurnUsage : null,
			};
		}

		return { isLast, agentOrPlanStreaming, liveThoughtMeta, awaitingAsyncWorkHere };
	};

	/** 会话信息面板数据：身份/消息数/上下文计量/费用均取自当前会话真实快照 */
	const sessionInfoData = useMemo<SessionInfoData | null>(() => {
		if (!hasConversation) {
			return null;
		}
		return {
			threadId: currentId,
			workspace,
			model: sharedComposerProps.modelPillLabel || null,
			messageCount: persistedMessageCount,
			// info 传入空片段只统计历史与权威用量，得到会话级上下文水位
			contextMeter: sharedComposerProps.computeContextMeter?.([]) ?? null,
			cost: sharedComposerProps.composerCost ?? null,
		};
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [
		hasConversation,
		currentId,
		workspace,
		sharedComposerProps.modelPillLabel,
		persistedMessageCount,
		sharedComposerProps.computeContextMeter,
		sharedComposerProps.composerCost,
	]);

	/**
	 * 后台结果触发轮关联：由 initiatesTurn 的后台投递消息开启，
	 * 其后助手消息标注对应 jobId，用于在操作栏展示抽屉入口。
	 */
	const asyncJobByAssistantIndex = useMemo(() => {
		const map = new Map<number, string>();
		/** 当前后台投递轮关联的任务 id（真实用户消息开启新轮时清空） */
		let activeJobId: string | null = null;
		for (let i = 0; i < displayMessages.length; i += 1) {
			const message = displayMessages[i];
			if (!message) {
				continue;
			}
			if (message.role === 'user') {
				const job = message.meta?.asyncJob;
				if (job?.initiatesTurn) {
					activeJobId = job.jobId;
				} else if (!isAsideChatMessage(message)) {
					activeJobId = null;
				}
				continue;
			}
			if (message.role === 'assistant' && activeJobId) {
				map.set(i, activeJobId);
			}
		}
		return map;
	}, [displayMessages]);

	// info 插件槽位上下文：线程/工作区/文案由面板现有 props 组装，工作流 id 缺省 null
	const chatSlotContext = useMemo<PluginSlotContext>(
		() => ({
			threadId: messagesThreadId,
			workspaceRoot: workspace,
			activeWorkflowId: null,
			t,
		}),
		[messagesThreadId, workspace, t]
	);

	// info 结构化待答问题交互（官方 conversation.composer 链的 pendingInteraction）
	const pendingInteraction = useMemo(
		() => createPendingQuestionInteraction(userInputRequest, onUserInputSubmit),
		[userInputRequest, onUserInputSubmit]
	);

	// info 当前待答是否为 Computer Use 审批题（由官方审批卡接管，旧 ask 弹框不重复弹出）
	const cuaApprovalPending = useMemo(
		() => isCuaApprovalRequest(userInputRequest),
		[userInputRequest]
	);

	const messageNodeAtIndex = (i: number): ReactNode => {
			const m = displayMessages[i];
			if (!m) {
				return null;
			}
			const convoKey = conversationRenderKey;
			const { isLast, agentOrPlanStreaming, liveThoughtMeta } = computeAssistantRuntime(i);
			// info 末轮聚焦填充仅对进行中的轮次生效：轮次已结束（完成/失败/中止）就归零，
			// info 否则补高把内容撑到视口底部，审阅改动条与回复内容之间出现大片空白
			const assistantTurnFocusFillPx =
				m.role === 'assistant' &&
				i === lastAssistantMessageIndex &&
				isLast &&
				awaitingReply &&
				m.status !== 'failed' &&
				m.status !== 'aborted'
					? effectiveActiveTurnSpacerPx
					: 0;

			const pendingEmptyAssistant =
				m.role === 'assistant' &&
				m.content.trim() === '' &&
				awaitingReply &&
				isLast;
			// agent/plan 模式下 outcome 气泡为空但工具块在运行时，显示「执行中」等待指示（修复裸空槽）
			const agentWorkingEmptyAssistant =
				pendingEmptyAssistant &&
				agentOrPlanStreaming &&
				liveThoughtMeta != null;
			// info aside 投递消息不算可编辑的用户消息；无落库 id 的乐观消息暂不提供编辑（避免锚点漂移）
			const userMessageIndex =
				i < persistedMessageCount && m.role === 'user' && !isAsideChatMessage(m) && !!m.id ? i : -1;
			const isEditingThisUser = userMessageIndex >= 0 && resendFromUserIndex === userMessageIndex;

			if (m.role === 'user' && isEditingThisUser) {
				return (
					<div ref={inlineResendRootRef} className="ref-msg-slot ref-msg-slot--composer">
						<ChatComposer
							{...sharedComposerProps}
							{...composerOverlaysComposerProps}
							{...modelPickerComposerProps}
							composerScope={composerScope}
							slot="inline"
							sessionId={messagesThreadId ?? undefined}
							canSendReady={composerSendReady}
							extraClass="ref-capsule--inline-edit"
							showGitBranchRow={false}
							onOpenVoiceDiscussion={openVoiceDiscussion}
						/>
					</div>
				);
			}

			if (m.role === 'user') {
				// info 语音讨论 Brief 卡片消息：内联展示在消息流当前轮次位置，不提供用户气泡编辑/右键
				if (m.meta?.voiceBrief) {
					const voiceBrief = m.meta.voiceBrief;
					const briefMessageId = m.id;
					return (
						<div className="ref-msg-slot ref-msg-slot--user ref-voice-brief-slot">
							<BriefCard
								brief={voiceBrief}
								onSendText={sendTextToModel}
								onContinue={continueVoiceDiscussion}
								onRemove={
									briefMessageId
										? () => handleRemoveInlineVoiceBrief(briefMessageId, voiceBrief.sessionId)
										: undefined
								}
							/>
						</div>
					);
				}
				// info 异步通知（notify 命中批次）：渲染折叠系统事件卡，不显示为用户气泡（历史数据以信封识别）
				if (isSystemNoticeMessage(m)) {
					return (
						<div className="ref-msg-slot ref-msg-slot--user">
							<SystemNoticeCard content={m.content} />
						</div>
					);
				}
				// info 分叉摘要卡（真实 branch_summary 投影）：优先于压缩卡，避免同一标记重复渲染
				const branchSummary = resolveBranchSummaryMeta(m);
				if (branchSummary) {
					return (
						<div className="ref-msg-slot ref-msg-slot--user">
							<BranchSummaryCard meta={branchSummary} />
						</div>
					);
				}
				// info 压缩提示消息（上下文压缩落库的摘要/标记）：渲染系统提示卡，不提供 inline-resend 编辑入口
				if (m.meta?.compaction) {
					return (
						<div className="ref-msg-slot ref-msg-slot--user">
							<CompactionNoticeCard meta={m.meta.compaction} content={m.content} />
						</div>
					);
				}
				// info 压缩救援分隔线（细线+徽标；与压缩卡互斥，Q1 形态；按设置开关渲染；带「查看压缩前」跳回入口）
				if (m.meta?.compactionDivider) {
					// 分隔线消息 id（跳回 RPC 的压缩边界锚点；缺失时不挂载入口）
					const dividerMessageId = m.id;
					return (
						<div className="ref-msg-slot ref-msg-slot--user">
							<CompactionDividerCard
								meta={m.meta}
								showDivider={compactionDisplay.showDivider !== false}
								showSavings={compactionDisplay.showSavings !== false}
								expanding={dividerMessageId !== undefined && resumingDividerId === dividerMessageId}
								onExpand={
									dividerMessageId
										? () => {
												void resumeFromSummary(dividerMessageId);
											}
										: undefined
								}
							/>
						</div>
					);
				}
				// info aside 消息（审查建议）：渲染审查卡片，不提供 inline-resend 编辑入口
				if (m.meta?.advisor) {
					return (
						<div className="ref-msg-slot ref-msg-slot--user">
							<AdvisorNoteCard meta={m.meta.advisor} />
						</div>
					);
				}
				const userSegs = cachedUserMessageToSegments(m.content, m.parts);

				return (
					<div
						className="ref-msg-slot ref-msg-slot--user"
						onContextMenu={(event) => {
							if (!m.id) {
								return;
							}
							event.preventDefault();
							setTurnActionsMenuIndex(i);
						}}
					>
						{/* info 官方 conversation.chat.user.before 槽（第四轮 P1）：用户消息前置插件面 */}
						<PluginSlotOutlet
							slotId="conversation.chat.user.before"
							context={{
								...chatSlotContext,
								messageId: m.id ?? null,
								messageIndex: i,
							}}
						/>
						<PluginSlotGroup
							slotIds={[
								'conversation.chat.user-actions',
								'conversation.chat.user.images',
								'conversation.user.text.node',
							]}
							context={{
								...chatSlotContext,
								messageId: m.id ?? null,
								messageIndex: i,
							}}
						/>
						<UserMessageBubble
							segments={userSegs}
							disabled={awaitingReply}
							title={awaitingReply ? t('app.userMsgGenerating') : t('app.userMsgEditHint')}
							onClick={() => {
								if (awaitingReply) {
									return;
								}
								onStartInlineResend(userMessageIndex, m.content, m.parts, m.id);
							}}
							onFileClick={onOpenWorkspaceFile}
							onPasteClick={(name, text, lines) => setPastePreview({ name, text, lines })}
						/>
						{m.id ? (
							<TurnActionsBar
								items={turnActions.actionsFor(i)}
								ariaLabel={turnActionsMenuLabel}
								onRun={(action) => turnActions.runAction(i, action)}
							/>
						) : null}
						{/* info 插件消息槽：用户消息之后（压缩卡/aside 卡等特殊分支不挂载） */}
						<PluginSlotOutlet
							slotId="chat.message.after"
							context={{
								...chatSlotContext,
								messageId: m.id ?? null,
								messageIndex: i,
							}}
						/>
						{turnActionsMenuIndex === i ? (
							<TurnActionsContextMenu
								items={turnActions.actionsFor(i)}
								ariaLabel={turnActionsMenuLabel}
								onRun={(action) => turnActions.runAction(i, action)}
								onClose={closeTurnActionsMenu}
							/>
						) : null}
					</div>
				);
			}

			/**
			 * Agent / Plan 模式下「过程内容」已经被搬到 user 气泡正下方的 preflight row（见
			 * buildFlatMessageRows），assistant 气泡只渲染 outcome（file_edit / 收尾总结等）。
			 * 其他场景（普通聊天、错误气泡、ask/debug 等）保持 'all' 整段渲染。
			 */
			const useAgentSplit =
				m.role === 'assistant' &&
				(composerMode === 'plan' ||
					composerMode === 'agent' ||
					assistantMessageUsesAgentToolProtocol(m.content)) &&
				!isChatAssistantErrorLine(m.content, t);
			const chatRenderMode: ComponentProps<typeof ChatMarkdown>['renderMode'] = useAgentSplit
				? 'outcome'
				: 'all';
			// info 部分落盘轮终态：failed 渲染失败态（复用 error 气泡样式）+ 重试；aborted 渲染中止标记
			const isFailedPartial = m.role === 'assistant' && m.status === 'failed';
			// info 当前错误轮是否正在提交重试（仅本行禁用并显示忙碌反馈）
			const retryKey = m.id ?? `idx-${i}`;
			const retryBusy = retryingFailedKey === retryKey;
			// info 当前错误轮：失败终态或错误文案；仅最近一条错误轮展示可操作横幅
			const isErrorTurn =
				m.role === 'assistant' && (isFailedPartial || isChatAssistantErrorLine(m.content, t));
			// info 错误横幅仅挂在最近一条错误轮；出现下一条/恢复时自动失效
			const showErrorBanner = isErrorTurn && i === lastAssistantMessageIndex;
			// info 本横幅是否已被关闭（按消息键隔离，关闭只影响本横幅）
			const errorBannerDismissed = dismissedErrorKey === retryKey;
			// info 纯复述子代理回复的父级消息：折叠为一行汇总条，不重复主对话产物
			const foldedSubAgentText = m.role === 'assistant' ? foldedSubAgentMessages.get(m) : undefined;
			const foldedSubAgentMessage = foldedSubAgentText !== undefined;
			// info 朗读入口仅对完成态且有正文的助手消息展示（折叠条不提供朗读）
			const speakKey = `speak-${conversationRenderKey}-${i}`;
			const canSpeak =
				m.role === 'assistant' &&
				Boolean(m.content.trim()) &&
				!agentWorkingEmptyAssistant &&
				!pendingEmptyAssistant &&
				!isFailedPartial &&
				!foldedSubAgentMessage &&
				!isChatAssistantErrorLine(m.content, t) &&
				!(isLast && awaitingReply);
			// info 后台结果触发的回复：操作栏提供后台任务抽屉入口并携带对应任务 id
			const asyncJobId = m.role === 'assistant' ? asyncJobByAssistantIndex.get(i) : undefined;
			const canOpenAsyncJob = Boolean(asyncJobId && onOpenAsyncJobs);
			// info 侧边对话工具栏入口：宿主注入回调且有正文的助手消息展示（朗读按钮左侧）
			const sideAskAvailable =
				onAskInSideConversation != null &&
				m.role === 'assistant' &&
				Boolean(m.content.trim()) &&
				!isFailedPartial &&
				!foldedSubAgentMessage;

			return (
				<div
					key={`a-${convoKey}-${i}`}
					className="ref-msg-slot ref-msg-slot--assistant"
					onContextMenu={(event) => {
						if (!m.id) {
							return;
						}
						event.preventDefault();
						setTurnActionsMenuIndex(i);
					}}
				>
					{showErrorBanner ? (
						<AgentErrorBanner
							content={m.content}
							error={m.error}
							dismissed={errorBannerDismissed}
							retrying={retryBusy}
							onRetry={
								onRetryFailedAssistant ? () => handleRetryFailed(i, m.id) : undefined
							}
							onRetryTurn={onRetryTurn ? () => handleRetryTurnBanner(i, m.id) : undefined}
							onDismiss={() => dismissErrorBanner(retryKey)}
						/>
					) : null}
					<AssistantMessageBody>
						{agentWorkingEmptyAssistant ? (
							// agent/plan 工具执行期间的等待指示：脉冲点 + 执行中文案（避免工具链运行时 outcome 气泡空白）
							// info 文案按活动来源区分：有子 Agent 会话在跑才提示「子任务」，否则为主循环工具执行，避免误导用户去侧栏找子 Agent
							<span className="ref-bubble-working" aria-live="polite">
								<span className="ref-bubble-pending-dot" />
								<span className="ref-bubble-pending-dot" />
								<span className="ref-bubble-pending-dot" />
								<span className="ref-bubble-working-text">
									{hasActiveSubAgent ? t('app.assistantWorking') : t('app.assistantWorkingTools')}
								</span>
							</span>
						) : pendingEmptyAssistant ? (
							<>
								<span className="ref-bubble-pending" aria-hidden>
									<span className="ref-bubble-pending-dot" />
									<span className="ref-bubble-pending-dot" />
									<span className="ref-bubble-pending-dot" />
								</span>
								{assistantTurnFocusFillPx > 0 ? (
									<div
										className="ref-md-root ref-md-root--agent-chat"
										data-turn-focus-fill-px={String(assistantTurnFocusFillPx)}
										style={{ paddingBottom: `${assistantTurnFocusFillPx}px` }}
										aria-hidden
									/>
								) : null}
							</>
						) : foldedSubAgentMessage ? (
							<SubAgentDigestCard content={foldedSubAgentText} />
						) : (
							<ChatMarkdown
							threadId={messagesThreadId ?? currentId}
								content={m.content}
								thinking={m.thinking}
								errorInfo={m.error}
								agentUi={
									composerMode === 'plan' ||
									composerMode === 'agent' ||
									assistantMessageUsesAgentToolProtocol(m.content)
								}
								assistantBubbleVariant={
								m.role === 'assistant' &&
								(isChatAssistantErrorLine(m.content, t) || isFailedPartial)
									? 'error'
									: 'default'
							}
								planUi={composerMode === 'plan'}
								workspaceRoot={workspace}
								onOpenAgentFile={onOpenAgentConversationFile}
								onRunCommand={onRunCommand}
								streamingToolPreview={null}
								showAgentWorking={agentOrPlanStreaming}
								hidePendingActivityTextCluster
								liveAgentBlocksState={null}
								liveThoughtMeta={null}
								revertedPaths={revertedFiles}
								revertedChangeKeys={revertedChangeKeys}
								allowAgentFileActions={
									composerMode === 'agent' && !awaitingReply && i === lastAssistantMessageIndex
								}
								skipPlanTodo
								renderMode={chatRenderMode}
								typewriter={isLast && awaitingReply}
								turnFocusFillPx={assistantTurnFocusFillPx}
						/>
						)}
						{canSpeak || i === reviewBarAnchorIndex || m.id || sessionInfoData || canOpenAsyncJob ? (
							<div className="ref-msg-actions-row">
								{/* info 官方 conversation.chat.text-interaction 槽（第四轮 P1）：助手消息文本交互前置插件面 */}
								<PluginSlotOutlet
									slotId="conversation.chat.text-interaction"
									context={{
										...chatSlotContext,
										messageId: m.id ?? null,
										messageIndex: i,
									}}
								/>
								<TurnActionsBar
									items={m.id ? turnActions.actionsFor(i) : []}
									ariaLabel={turnActionsMenuLabel}
									onRun={(action) => turnActions.runAction(i, action)}
									className="ref-turn-actions--assistant"
									active={
										(i === reviewBarAnchorIndex && reviewChangesVisible) ||
										speechPlayback.stateFor(speakKey) === 'playing' ||
										speechPlayback.stateFor(speakKey) === 'pending' ||
										sessionInfoOpenKey === `assistant-${i}`
									}
									extraActions={
										canSpeak ||
										i === reviewBarAnchorIndex ||
										sideAskAvailable ||
										sessionInfoData ||
										canOpenAsyncJob ? (
											<>
												{canOpenAsyncJob && asyncJobId ? (
													<button
														type="button"
														className="ref-turn-actions__btn"
														data-async-job-id={asyncJobId}
														title={t('agent.asyncJob.viewInDrawer')}
														aria-label={t('agent.asyncJob.viewInDrawer')}
														onClick={() => onOpenAsyncJobs?.(asyncJobId)}
													>
														<IconTerminal />
													</button>
												) : null}
												{sideAskAvailable ? (
													<button
														type="button"
														className="ref-turn-actions__btn"
														title={t('sideConversation.askInSide')}
														aria-label={t('sideConversation.askInSide')}
														onClick={() => onAskInSideConversation?.(m, m.id ?? null)}
													>
														<IconSplitHorizontal />
													</button>
												) : null}
												{canSpeak ? (
													<AssistantSpeakButton
														inline
														state={speechPlayback.stateFor(speakKey)}
														failed={speechPlayback.failedKey === speakKey}
														onToggle={() => void speechPlayback.toggle(speakKey, m.content)}
													/>
												) : null}
												{i === reviewBarAnchorIndex ? (
													<ReviewChangesButton
														inline
														visible={reviewChangesVisible}
														onToggle={handleToggleReviewChanges}
													/>
												) : null}
												{sessionInfoData ? (
													<SessionInfoPanel
														t={t}
														data={sessionInfoData}
														open={sessionInfoOpenKey === `assistant-${i}`}
														onOpenChange={(next) =>
															setSessionInfoOpenKey(next ? `assistant-${i}` : null)
														}
													/>
												) : null}
											</>
										) : undefined
									}
								/>
							</div>
						) : null}
						{/* info 插件消息槽：助手消息动作行之后（插件可在消息下方挂载 UI） */}
						<PluginSlotOutlet
							slotId="chat.message.after"
							context={{
								...chatSlotContext,
								messageId: m.id ?? null,
								messageIndex: i,
							}}
						/>
						{m.role === 'assistant' && m.id && messagesThreadId ? (
							<DshActionCardTail sessionId={messagesThreadId} messageId={m.id} t={t} />
						) : null}
						<PluginSlotGroup
							slotIds={[
								'conversation.chat.aside',
								'conversation.chat.commandview',
								'conversation.chat.message.images',
								'conversation.chat.node',
								'conversation.chat.reasoning.body',
								'conversation.trajectory.images',
								'deliverables.review.file.actions',
							]}
							context={{
								...chatSlotContext,
								messageId: m.id ?? null,
								messageIndex: i,
							}}
						/>
						{isFailedPartial && onRetryFailedAssistant && (!showErrorBanner || errorBannerDismissed) ? (
							// info 失败轮重试入口：定位本轮用户消息原样重发（复用 chat:editResend 覆盖语义）；
							// info 历史失败轮 / 横幅关闭后显示：横幅接管期间不重复渲染（vite 合并语义）
							<div className="ref-msg-failed-row">
								{/* info 结构化错误元信息（实时失败轮由 error 事件携带；落库后详情已在正文，此处仅技术标识） */}
								{m.error && (m.error.statusCode !== undefined || m.error.code) ? (
									<span className="ref-msg-error-meta">
										{[
											m.error.statusCode !== undefined ? `HTTP ${m.error.statusCode}` : null,
											m.error.code ?? null,
										]
											.filter(Boolean)
											.join(' · ')}
									</span>
								) : null}
								<button
									type="button"
									className={`ref-msg-retry-btn${retryBusy ? ' is-busy' : ''}`}
									title={retryBusy ? t('app.msgRetryBusy') : t('app.msgRetryBtn')}
									aria-label={retryBusy ? t('app.msgRetryBusy') : t('app.msgRetryBtn')}
									aria-busy={retryBusy}
									// info 仅拦截「本次已提交、尚未送达」的连点；其他线程等待态不阻塞本线程重试
									disabled={retryBusy}
									onClick={() => handleRetryFailed(i, m.id)}
								>
									<IconRefresh />
								</button>
							</div>
						) : null}
						{m.role === 'assistant' && m.status === 'aborted' ? (
							<div className="ref-msg-aborted-tag">{t('app.msgAbortedTag')}</div>
						) : null}
						{m.role === 'assistant' && m.meta?.systemEvent ? (
							// info 系统通知触发的回复（后台任务投递轮的收尾确认）：标注来源，避免被误读为用户提问的回答
							<div className="ref-msg-system-event-tag">{t('agent.asyncJob.systemNotice')}</div>
						) : null}
						{/* info 待审补丁汇总卡：跟随最近一轮 assistant 回复底部，与会话级「审阅改动」开关联动 */}
						{i === reviewBarAnchorIndex && reviewChangesVisible ? (
							<ChangeReviewBar
								patches={pendingAgentPatches}
								expanded={reviewBarExpanded}
								onToggleExpanded={() => setReviewBarExpanded((v) => !v)}
								busy={agentReviewBusy}
								workspaceRoot={workspace}
								className="ref-crb"
								onOpenFile={(rel, line, end, options) =>
									onOpenAgentConversationFile(rel, line, end, {
										...options,
										allowReviewActions: true,
									})
								}
								onApplyAll={onApplyAgentPatchesAll}
								onDiscard={onDiscardAgentReview}
								onApplyOne={onApplyAgentPatchOne}
							/>
						) : null}
					</AssistantMessageBody>
					{turnActionsMenuIndex === i ? (
						<TurnActionsContextMenu
							items={turnActions.actionsFor(i)}
							ariaLabel={turnActionsMenuLabel}
							onRun={(action) => turnActions.runAction(i, action)}
							onClose={closeTurnActionsMenu}
						/>
					) : null}
				</div>
			);
	};

	/**
	 * 渲染挂在 user 气泡正下方的「过程区」独立行。
	 * 数据源是「下一条 assistant 消息」的 content + liveBlocks（如果该 assistant 是流式末条）。
	 * 不带 `data-msg-index`，高度通过 `data-preflight-for` 由测量 effect 写入
	 * `preflightRowHeightsRef`，仅参与向上懒加载的高度预算。
	 */
	const buildPreflightRowForAssistant = (
		assistantIdx: number,
		turnOwnerUserIndex: number | null
	): ChatRenderRow | null => {
		const m = displayMessages[assistantIdx];
		if (!m || m.role !== 'assistant') return null;
		// 旧 team 流程走独立时间线；v2 team 模式（无 teamSession）按 agent 过程区渲染；
		if ((composerMode === 'team' && teamSession) || composerMode === 'ask' || composerMode === 'debug') return null;
		if (isChatAssistantErrorLine(m.content, t)) return null;
		const useAgentSplit =
			composerMode === 'plan' ||
			composerMode === 'agent' ||
			assistantMessageUsesAgentToolProtocol(m.content);
		if (!useAgentSplit) return null;

		const { agentOrPlanStreaming, awaitingAsyncWorkHere } =
			computeAssistantRuntime(assistantIdx);
		// info 落定异常提示只挂在本轮末条过程区壳头，且仅在壳头承接状态行的布局下（其余布局由连接线展示）
		const showSettledNote =
			preflightCarriesRequestStatus &&
			!awaitingReply &&
			assistantIdx === lastAssistantMessageIndex;

		// 完整复用 assistant 气泡的双层 DOM（slot + body），让浏览器自动产出与下方
		// assistant 气泡 .ref-md-root--agent-chat 完全相同的内容宽度，无须任何手动计算。
		const rowId = `row-${conversationRenderKey}-preflight-${assistantIdx}`;
		return {
			key: rowId,
			rowId,
			messageIndex: null,
			turnOwnerUserIndex,
			isTurnStart: false,
			stickyUserIndex: null,
			className: 'ref-msg-row-measure ref-msg-preflight-row',
			dataPreflightFor: assistantIdx,
			content: (
				<div className="ref-msg-slot ref-msg-slot--assistant ref-msg-slot--preflight">
					<AssistantMessageBody>
						<ChatMarkdown
							threadId={messagesThreadId ?? currentId}
							content={m.content}
							thinking={m.thinking}
							agentUi
							planUi={composerMode === 'plan'}
							workspaceRoot={workspace}
							onOpenAgentFile={onOpenAgentConversationFile}
							onRunCommand={onRunCommand}
							streamingToolPreview={null}
							showAgentWorking={agentOrPlanStreaming}
							hidePendingActivityTextCluster
							liveAgentBlocksState={null}
							liveThoughtMeta={null}
							revertedPaths={revertedFiles}
							revertedChangeKeys={revertedChangeKeys}
							skipPlanTodo
							awaitingAsyncWork={awaitingAsyncWorkHere}
							onStopAwaitingAsyncWork={onStopAwaitingAsyncWork}
							renderMode="preflight"
							typewriter={false}
							preflightStatusNote={showSettledNote ? settledRequestNote ?? undefined : undefined}
							shouldInstantTogglePreflight={shouldInstantTogglePreflight}
							onPreflightLayoutChange={notifyPreflightLayoutChange}
						/>
					</AssistantMessageBody>
				</div>
			),
		};
	};

	const buildMessageRow = (
		messageIndex: number,
		turnOwnerUserIndex: number | null
	): ChatRenderRow => {
		const message = displayMessages[messageIndex]!;
		// info aside 投递消息不设轮次锚点/sticky（后台任务卡片不得吸顶覆盖真实用户消息）
		const isTurnStart = message.role === 'user' && !isAsideChatMessage(message);
		// info 稳定 key：有落库 id 用 id，避免历史切片/追加上移导致行重挂载
		const rowId = buildChatRowId(conversationRenderKey, message, messageIndex);
		return {
			key: rowId,
			rowId,
			messageIndex,
			turnOwnerUserIndex,
			isTurnStart,
			stickyUserIndex: isTurnStart ? messageIndex : null,
			className: `ref-msg-row-measure${message.role === 'assistant' ? ' ref-msg-row-measure--assistant' : ''}`,
			dataMsgIndex: messageIndex,
			content: messageNodeAtIndex(messageIndex),
		};
	};

	const buildSubAgentTaskCardsRow = (
		turnOwnerUserIndex: number | null,
		grid: ReactNode,
		anchorKey: string
	): ChatRenderRow => ({
		key: `row-${conversationRenderKey}-sub-agents-${anchorKey}`,
		rowId: `row-${conversationRenderKey}-sub-agents-${anchorKey}`,
		messageIndex: null,
		turnOwnerUserIndex,
		isTurnStart: false,
		stickyUserIndex: null,
		className: 'ref-msg-row-measure ref-msg-row-measure--assistant',
		content: (
			<div className="ref-msg-slot ref-msg-slot--assistant ref-msg-slot--sub-agents">
				<AssistantMessageBody>{grid}</AssistantMessageBody>
			</div>
		),
	});

	/** 按轮「审阅改动」折叠条行：跟随每轮最后一条 assistant 消息底部 */
	const buildFileChangesBarRow = (
		turn: AgentTurnFileChanges,
		turnOwnerUserIndex: number | null
	): ChatRenderRow => {
		const rowId = `row-${conversationRenderKey}-tcb-${turn.turnId}`;
		return {
			key: rowId,
			rowId,
			messageIndex: null,
			turnOwnerUserIndex,
			isTurnStart: false,
			stickyUserIndex: null,
			className: 'ref-msg-row-measure ref-msg-row-measure--assistant',
			content: (
				<div className="ref-msg-slot ref-msg-slot--tcb">
					<AssistantMessageBody>
						<ChangeSummaryBar
							turn={turn}
							expanded={expandedTurnIds.has(turn.turnId)}
							onToggleExpanded={() => toggleTurnBarExpanded(turn.turnId)}
							busy={turnReviewBusy}
							revertableSnapshotPaths={revertableSnapshotPaths}
							revertNotice={revertNotice}
							showNotice={turnNoticeSourceId === turn.turnId && revertNotice != null}
							onDismissNotice={handleDismissTurnNotice}
							onOpenFile={(rel, startLine, diff) => handleTurnOpenFile(turn, rel, startLine, diff)}
							onOpenPanel={() => handleTurnOpenPanel(turn)}
							onKeepFiles={(paths) => void onKeepTurnEdits(paths)}
							onRevertFiles={() => handleTurnRevertFiles(turn)}
							onKeepFile={(rel) => void onKeepFileEdit(rel)}
							onRevertFile={(rel) => void onRevertFileEdit(rel)}
						/>
					</AssistantMessageBody>
				</div>
			),
		};
	};

	/**
	 * 构建历史团队轮次行（只读：不渲染审批操作，任务卡可打开专家详情）
	 * @param turn 团队轮次快照
	 * @param turnOwnerUserIndex 该轮用户消息下标
	 * @returns 时间线渲染行
	 */
	const buildHistoricalTeamTurnRows = (
		turn: TeamSessionSnapshot,
		turnOwnerUserIndex: number | null
	): ChatRenderRow[] => {
		const session = teamTurnSessions.get(turn) ?? buildTeamSessionFromSnapshot(turn);
		const timeline = buildTeamConversationTimeline(session, []);
		const rows: ChatRenderRow[] = [];
		for (const entry of timeline.entries) {
			if (entry.kind === 'leader_message') {
				rows.push(buildHistoricalTeamLeaderRow(turnOwnerUserIndex, entry.content, `history-${entry.id}`));
				continue;
			}
			if (entry.kind === 'task_card') {
				rows.push(buildTeamTaskRow(turnOwnerUserIndex, entry.item, null));
				continue;
			}
			if (entry.kind === 'plan_revision') {
				const rowId = `row-${conversationRenderKey}-history-${entry.id}`;
				rows.push({
					key: rowId,
					rowId,
					messageIndex: null,
					turnOwnerUserIndex,
					isTurnStart: false,
					stickyUserIndex: null,
					className: 'ref-msg-row-measure ref-msg-row-measure--team-plan',
					dataContentBottom: true,
					content: (
						<div className="ref-msg-slot ref-msg-slot--assistant ref-msg-slot--team-plan">
							<TeamPlanRevisionCard
								revision={entry.revision}
								onHeightMayChange={notifyTeamCardLayoutChange}
							/>
						</div>
					),
				});
			}
			// info 历史 plan_proposal 不重建审批卡：提案内容未随轮次持久化，避免误导性只读/可操作卡
		}
		return rows;
	};

	const buildFlatMessageRows = (): ChatRenderRow[] => {
		const t0 = isDevEnv ? performance.now() : 0;
		const rows: ChatRenderRow[] = [];
		let turnOwnerUserIndex: number | null = null;
		for (let i = messageStartIndex - 1; i >= 0; i--) {
			const message = displayMessages[i];
			// info aside 投递消息不接管轮次归属，回落到上一个真实用户轮
			if (message && message.role === 'user' && !isAsideChatMessage(message)) {
				turnOwnerUserIndex = i;
				break;
			}
		}
		for (let i = messageStartIndex; i < displayMessages.length; i++) {
			const m = displayMessages[i]!;
			// info 后台任务结果只进后台任务抽屉，不再在消息流中渲染投递卡片
			if (m.meta?.asyncJob) {
				continue;
			}
			// assistant 之前如有 preflight 内容，先插入一条独立 preflight row（贴在前一条 user 下方）
			if (m.role === 'assistant') {
				// info 历史团队轮次按 assistant 消息锚点前置（旧记录缺用户消息锚点时使用）
				const beforeTurn = m.id ? teamTurnAnchors.beforeAssistantMessageId.get(m.id) : undefined;
				if (beforeTurn) {
					rows.push(...buildHistoricalTeamTurnRows(beforeTurn, turnOwnerUserIndex));
				}
				const preflightRow = buildPreflightRowForAssistant(i, turnOwnerUserIndex);
				if (preflightRow) rows.push(preflightRow);
				// info 锚定卡片行：挂到创建这批子任务的 assistant 消息前（key 带消息下标保证唯一）
				const anchoredGrid = subAgentTaskCardsByAnchor?.byAnchor.get(i);
				if (anchoredGrid) {
					rows.push(buildSubAgentTaskCardsRow(turnOwnerUserIndex, anchoredGrid, `msg-${i}`));
				}
				// info 无锚点卡片回落最新轮位置（沿用原行为：最新轮最后一条 assistant 前）
				if (subAgentTaskCardsByAnchor?.latest && i === lastAssistantInLatestTurnIndex) {
					rows.push(buildSubAgentTaskCardsRow(turnOwnerUserIndex, subAgentTaskCardsByAnchor.latest, 'latest'));
				}
				rows.push(buildMessageRow(i, turnOwnerUserIndex));
				// info 按轮审阅改动折叠条：挂在每轮最后一条 assistant 行之后（流式进行中的末条除外）
				const barTurn = barAnchorByAssistantIndex.get(i);
				// info live 尾部独立渲染时，历史末条不是正在流式的消息，仍需展示其审阅改动条；
				// info 会话级「审阅改动」关闭时按轮折叠条一并隐藏，避免只关掉汇总卡却仍留一列改动栏
				if (
					barTurn &&
					shouldRenderTurnChangesBar({
						hasTurnChanges: true,
						reviewChangesVisible,
						awaitingReply,
						hasLiveTail,
						isLastMessage: i === displayMessages.length - 1,
					})
				) {
					rows.push(buildFileChangesBarRow(barTurn, turnOwnerUserIndex));
				}
				continue;
			}
			// info aside 投递消息不接管轮次归属，保持上一个真实用户轮
			if (!isAsideChatMessage(m)) {
				turnOwnerUserIndex = i;
			}
			rows.push(buildMessageRow(i, turnOwnerUserIndex));
			// info 历史团队轮次紧跟对应用户消息渲染（跨 composerMode 保留完整时间线）
			if (m.role === 'user' && m.id) {
				const turn = teamTurnAnchors.afterUserMessageId.get(m.id);
				if (turn) {
					rows.push(...buildHistoricalTeamTurnRows(turn, i));
				}
			}
			if (
				subAgentTaskCardsByAnchor?.latest &&
				lastAssistantInLatestTurnIndex === -1 &&
				latestUserMessageIndex === i
			) {
				rows.push(buildSubAgentTaskCardsRow(turnOwnerUserIndex, subAgentTaskCardsByAnchor.latest, 'latest'));
			}
		}
		// info 无锚点历史团队轮次回退追加到历史末尾（旧记录兼容）
		for (const turn of teamTurnAnchors.trailing) {
			rows.push(...buildHistoricalTeamTurnRows(turn, latestUserMessageIndex));
		}
		if (isDevEnv) {
			const elapsed = performance.now() - t0;
			if (elapsed > 12) {
				debugLog(
					`[perf] renderChatMessageList: ${elapsed.toFixed(1)}ms, slice=${rows.length}/${displayMessages.length}, awaiting=${awaitingReply}`
				);
			}
		}
		return rows;
	};

	const buildTeamLeaderRow = (
		turnOwnerUserIndex: number | null,
		contentOverride?: string
	): ChatRenderRow | null => {
		if (!teamSession || composerMode !== 'team' || !hasConversation) {
			return null;
		}
		const workflow = teamSession.leaderWorkflow;
		const content = contentOverride ?? teamSession.leaderMessage ?? '';
		const lastAssistantContent =
			[...displayMessages].reverse().find((message) => message.role === 'assistant')?.content?.trim() || '';
		const hasLiveBlocks = (workflow?.liveBlocks.blocks.length ?? 0) > 0;
		const isBootstrapping = awaitingReply && !workflow && !content.trim();
		const isWorking = Boolean(workflow?.awaitingReply) || isBootstrapping;
		const hideAsDuplicateTerminalReply =
			teamSession.phase === 'delivering' &&
			teamSession.tasks.length === 0 &&
			lastAssistantContent.length > 0 &&
			lastAssistantContent === content.trim();
		if (!content.trim() && !isWorking && !hasLiveBlocks) {
			return null;
		}
		if (hideAsDuplicateTerminalReply) {
			return null;
		}
		const liveThoughtMeta =
			isWorking || workflow?.streamingThinking
				? {
						phase: (workflow?.streaming?.trim() ? 'streaming' : 'thinking') as 'thinking' | 'streaming' | 'done',
						elapsedSeconds: 0,
						streamingThinking: workflow?.streamingThinking ?? '',
						tokenUsage: workflow?.lastTurnUsage ?? null,
					}
				: null;
		const rowId = `row-${conversationRenderKey}-team-leader`;

		return {
			key: rowId,
			rowId,
			messageIndex: null,
			turnOwnerUserIndex,
			isTurnStart: false,
			stickyUserIndex: null,
			className: 'ref-msg-row-measure ref-msg-row-measure--team-leader',
			dataContentBottom: true,
			content: (
				<div className="ref-msg-slot ref-msg-slot--assistant">
					<AssistantMessageBody>
						<ChatMarkdown
							threadId={messagesThreadId ?? currentId}
							content={content}
							agentUi
							workspaceRoot={workspace}
							onOpenAgentFile={onOpenAgentConversationFile}
							onRunCommand={onRunCommand}
							showAgentWorking={isWorking}
							hidePendingActivityTextCluster
							liveAgentBlocksState={workflow?.liveBlocks ?? null}
							liveThoughtMeta={liveThoughtMeta}
							revertedPaths={revertedFiles}
							revertedChangeKeys={revertedChangeKeys}
							skipPlanTodo
							typewriter={isWorking}
						/>
					</AssistantMessageBody>
				</div>
			),
		};
	};

	const buildHistoricalTeamLeaderRow = (
		turnOwnerUserIndex: number | null,
		content: string,
		rowKey: string
	): ChatRenderRow => {
		const rowId = `row-${conversationRenderKey}-${rowKey}`;
		return {
			key: rowId,
			rowId,
			messageIndex: null,
			turnOwnerUserIndex,
			isTurnStart: false,
			stickyUserIndex: null,
			className: 'ref-msg-row-measure ref-msg-row-measure--team-leader',
			dataContentBottom: true,
			content: (
				<div className="ref-msg-slot ref-msg-slot--assistant">
					<AssistantMessageBody>
						<ChatMarkdown
							threadId={messagesThreadId ?? currentId}
							content={content}
							agentUi
							workspaceRoot={workspace}
							onOpenAgentFile={onOpenAgentConversationFile}
							onRunCommand={onRunCommand}
							hidePendingActivityTextCluster
							revertedPaths={revertedFiles}
							revertedChangeKeys={revertedChangeKeys}
							skipPlanTodo
						/>
					</AssistantMessageBody>
				</div>
			),
		};
	};

	const buildTeamTaskRow = (
		turnOwnerUserIndex: number | null,
		item: {
			id: string;
			roleType: Parameters<typeof TeamRoleAvatar>[0]['roleType'];
			expertAssignmentKey?: string;
			expertId?: string;
			roleKind: 'specialist' | 'reviewer';
			expertName: string;
			description: string;
			acceptanceCriteria?: string[];
			status: 'pending' | 'blocked' | 'in_progress' | 'completed' | 'failed' | 'revision';
		},
		activeTaskId: string | null = teamSession?.selectedTaskId ?? null
	): ChatRenderRow => {
		const criteria = sanitizeTeamCriteria(item.acceptanceCriteria);
		const rowId = `row-${conversationRenderKey}-team-item-${item.id}`;
		return {
			key: rowId,
			rowId,
			messageIndex: null,
			turnOwnerUserIndex,
			isTurnStart: false,
			stickyUserIndex: null,
			className: 'ref-msg-row-measure ref-msg-row-measure--team-item',
			dataContentBottom: true,
			content: (
				<div className="ref-msg-slot ref-msg-slot--assistant ref-msg-slot--team-item">
					<button
						type="button"
						className={`ref-team-timeline-item ${activeTaskId === item.id ? 'is-active' : ''}`}
						onClick={() => onSelectTeamExpert(item.id)}
					>
						<TeamRoleAvatar
							roleType={item.roleType}
							assignmentKey={item.expertAssignmentKey ?? item.expertId}
						/>
						<span className="ref-team-timeline-item-copy">
							<span className="ref-team-timeline-item-meta">{t(`team.timeline.role.${item.roleKind}`)}</span>
							<span className="ref-team-timeline-item-title">{item.expertName}</span>
							<span className="ref-team-timeline-item-body">{item.description}</span>
							{criteria.length > 0 ? (
								<ul className="ref-team-timeline-item-criteria">
									{criteria.map((criterion, idx) => (
										<li key={idx}>{criterion}</li>
									))}
								</ul>
							) : null}
						</span>
						<span className={`ref-team-expert-status ref-team-expert-status--${item.status}`}>
							{item.status === 'in_progress' ? <span className="ref-team-pulse" /> : null}
							{t(`team.timeline.status.${item.status}`)}
						</span>
					</button>
				</div>
			),
		};
	};

	const buildTeamTimelineRows = (): ChatRenderRow[] => {
		const nodes = buildFlatMessageRows();
		if (!teamSession || composerMode !== 'team' || !hasConversation || !teamConversationTimeline) {
			return nodes;
		}
		const teamTimeline = teamConversationTimeline;
		const turnOwnerUserIndex = latestUserMessageIndex;
		const timelineRows = teamTimeline.entries.map((entry) => {
			if (entry.kind === 'leader_message') {
				return buildHistoricalTeamLeaderRow(turnOwnerUserIndex, entry.content, entry.id);
			}
			if (entry.kind === 'plan_proposal') {
				const rowId = `row-${conversationRenderKey}-${entry.id}`;
				return (
					{
						key: rowId,
						rowId,
						messageIndex: null,
						turnOwnerUserIndex,
						isTurnStart: false,
						stickyUserIndex: null,
						className: 'ref-msg-row-measure ref-msg-row-measure--team-plan',
						dataContentBottom: true,
						content: (
							<div className="ref-msg-slot ref-msg-slot--assistant ref-msg-slot--team-plan">
								<TeamPlanReviewPanel
									proposal={entry.proposal}
									hideSummary={entry.hideSummary}
									onApprove={(fb) => onTeamPlanApprove(entry.proposal.proposalId, fb)}
									onReject={(fb) => onTeamPlanReject(entry.proposal.proposalId, fb)}
									onHeightMayChange={notifyTeamCardLayoutChange}
								/>
							</div>
						),
					}
				);
			}
			if (entry.kind === 'plan_revision') {
				const rowId = `row-${conversationRenderKey}-${entry.id}`;
				return (
					{
						key: rowId,
						rowId,
						messageIndex: null,
						turnOwnerUserIndex,
						isTurnStart: false,
						stickyUserIndex: null,
						className: 'ref-msg-row-measure ref-msg-row-measure--team-plan',
						dataContentBottom: true,
						content: (
							<div className="ref-msg-slot ref-msg-slot--assistant ref-msg-slot--team-plan">
								<TeamPlanRevisionCard
									revision={entry.revision}
									onHeightMayChange={notifyTeamCardLayoutChange}
								/>
							</div>
						),
					}
				);
			}
			return buildTeamTaskRow(turnOwnerUserIndex, entry.item);
		});
		const hasTrailingAssistantRow =
			lastAssistantMessageIndex === displayMessages.length - 1 &&
			lastAssistantMessageIndex >= messageStartIndex &&
			displayMessages[displayMessages.length - 1]?.role === 'assistant';
		const liveLeaderContent =
			hasTrailingAssistantRow && lastAssistantMessageIndex >= 0
				? displayMessages[lastAssistantMessageIndex]?.content ?? teamTimeline.currentLeaderMessage
				: teamTimeline.currentLeaderMessage;
		const currentLeaderRow = buildTeamLeaderRow(
			turnOwnerUserIndex,
			liveLeaderContent
		);
		const leaderWorkflow = teamSession.leaderWorkflow;
		const isLiveTeamReply =
			awaitingReply ||
			Boolean(leaderWorkflow?.awaitingReply) ||
			(leaderWorkflow?.liveBlocks.blocks.length ?? 0) > 0 ||
			Boolean(leaderWorkflow?.streamingThinking);
		const shouldKeepLiveLeaderAtBottom =
			teamSession.phase === 'synthesizing' ||
			teamSession.phase === 'delivering';
		const isTrailingDeliveryMessage =
			!awaitingReply &&
			hasTrailingAssistantRow;

		if (isLiveTeamReply) {
			if (hasTrailingAssistantRow && nodes.length > 0) {
				nodes.pop();
			}
			if (shouldKeepLiveLeaderAtBottom) {
				nodes.push(...timelineRows);
				if (currentLeaderRow) {
					nodes.push(currentLeaderRow);
				}
				return nodes;
			}
			if (currentLeaderRow) {
				nodes.push(currentLeaderRow);
			}
			nodes.push(...timelineRows);
			return nodes;
		}

		if (isTrailingDeliveryMessage) {
			const trailingAssistant = nodes.length > 0 ? nodes.pop() ?? null : null;
			nodes.push(...timelineRows);
			if (currentLeaderRow) {
				nodes.push(currentLeaderRow);
			}
			if (trailingAssistant) {
				nodes.push(trailingAssistant);
			}
			return nodes;
		}

		nodes.push(...timelineRows);
		if (currentLeaderRow) {
			nodes.push(currentLeaderRow);
		}
		return nodes;
	};

	const renderedChatRows =
		composerMode === 'team' ? buildTeamTimelineRows() : buildFlatMessageRows();
	// info live 助手尾部：独立订阅组件，作为最后两行挂在历史列表之后
	if (hasLiveTail) {
		const liveTailProps = {
			t,
			threadId: currentId,
			composerMode,
			awaitingReply,
			awaitingAsyncWork,
			hasActiveSubAgent,
			workspace,
			activeTurnFocusFillPx: effectiveActiveTurnSpacerPx,
			revertedFiles,
			revertedChangeKeys,
			streamStartedAtRef,
			firstTokenAtRef,
			onOpenAgentConversationFile,
			onRunCommand,
			onStopAwaitingAsyncWork,
			onPreflightLayoutChange: notifyPreflightLayoutChange,
			shouldInstantTogglePreflight,
		};
		const liveTurnOwner = latestUserMessageIndex;
		// info 过程区行：仅 agent/plan 拆分布局需要（普通聊天不拆）
		if (composerMode === 'plan' || composerMode === 'agent') {
			const preflightRowId = `row-${conversationRenderKey}-live-preflight`;
			renderedChatRows.push({
				key: preflightRowId,
				rowId: preflightRowId,
				messageIndex: null,
				turnOwnerUserIndex: liveTurnOwner,
				isTurnStart: false,
				stickyUserIndex: null,
				className: 'ref-msg-row-measure ref-msg-preflight-row',
				dataPreflightFor: displayMessages.length,
				content: <LiveAssistantTail variant="preflight" {...liveTailProps} />,
			});
		}
		const liveRowId = `row-${conversationRenderKey}-live-assistant`;
		renderedChatRows.push({
			key: liveRowId,
			rowId: liveRowId,
			messageIndex: null,
			turnOwnerUserIndex: liveTurnOwner,
			isTurnStart: false,
			stickyUserIndex: null,
			className: 'ref-msg-row-measure ref-msg-row-measure--assistant',
			dataContentBottom: true,
			content: <LiveAssistantTail variant="assistant" {...liveTailProps} />,
		});
	}
	// info 流式请求连接线：agent/plan 的过程区壳头已承接同一份状态，这里只服务其余布局；落定后保留异常静默提示
	if (requestLineMounted && currentId && composerMode !== 'team' && !preflightCarriesRequestStatus) {
		const requestLineRowId = `row-${conversationRenderKey}-request-line`;
		renderedChatRows.push({
			key: requestLineRowId,
			rowId: requestLineRowId,
			messageIndex: null,
			turnOwnerUserIndex: latestUserMessageIndex,
			isTurnStart: false,
			stickyUserIndex: null,
			className: 'ref-msg-row-measure ref-msg-row-measure--request-line',
			dataContentBottom: false,
			content: (
				<RequestConnectionLine
					t={t}
					threadId={currentId}
					awaitingReply={awaitingReply}
				/>
			),
		});
	}
	renderRowsRef.current = renderedChatRows;
	const renderedChatRowNodes = renderedChatRows.map((row) => {
		const isStickyRow =
			row.stickyUserIndex != null && row.stickyUserIndex === stickyUserIndex;
		const stickyModeClass =
			isStickyRow && composerMode === 'team'
				? ' ref-msg-sticky-user-wrap--team'
				: '';
		return (
			<div
				key={row.key}
				className={`${row.className}${isStickyRow ? ' ref-msg-sticky-user-wrap' : ''}${stickyModeClass}`}
				style={
					isStickyRow
						? ({ '--ref-sticky-user-top': `${stickyUserTopPx}px` } as CSSProperties)
						: undefined
				}
				data-row-id={row.rowId}
				data-msg-index={
					row.dataMsgIndex != null ? String(row.dataMsgIndex) : undefined
				}
				data-preflight-for={
					row.dataPreflightFor != null ? String(row.dataPreflightFor) : undefined
				}
				data-content-bottom={row.dataContentBottom ? 'true' : undefined}
				data-turn-owner={
					row.turnOwnerUserIndex != null ? String(row.turnOwnerUserIndex) : undefined
				}
				data-turn-start={row.isTurnStart ? 'true' : undefined}
			>
				{row.content}
			</div>
		);
	});
	/* 按 turn 分组：同一轮次的消息包在一个 ref-turn-container 内，
	   容器之间用 padding-bottom 提供 assistant → 下一条 user 的安全距离。
	   最新一轮若需要额外补高，会把空间补进最后一条 assistant 的内容容器内部，
	   这样自动置底就以消息容器底部为准，而不是 track 尾部的额外空白。 */
	const renderTurnContainers = (): ReactNode[] => {
		const containers: ReactNode[] = [];
		let currentTurnNodes: ReactNode[] = [];
		let currentTurnOwner: string | null = null;
		type TurnContainerNodeProps = {
			'data-turn-start'?: string;
			'data-turn-owner'?: string;
		};

		for (const node of renderedChatRowNodes) {
			if (!isValidElement<TurnContainerNodeProps>(node)) {
				currentTurnNodes.push(node);
				continue;
			}
			const isTurnStart = node.props['data-turn-start'] === 'true';
			const turnOwner =
				typeof node.props['data-turn-owner'] === 'string' ? node.props['data-turn-owner'] : null;

			if (isTurnStart && currentTurnNodes.length > 0) {
				containers.push(
					<div
						key={`turn-${currentTurnOwner}-${containers.length}`}
						className="ref-turn-container"
						data-turn-owner={currentTurnOwner ?? undefined}
					>
						{currentTurnNodes}
					</div>
				);
				currentTurnNodes = [];
			}

			currentTurnNodes.push(node);
			if (isTurnStart) {
				currentTurnOwner = turnOwner ?? null;
			}
		}

		if (currentTurnNodes.length > 0) {
			// info 收尾轮次容器：显式标记最后一个轮次容器，避免 track 尾部兄弟节点导致 :last-child 失效
			containers.push(
				<div
					key={`turn-${currentTurnOwner}-${containers.length}`}
					className="ref-turn-container ref-turn-container--last"
					data-turn-owner={currentTurnOwner ?? undefined}
				>
					{currentTurnNodes}
				</div>
			);
		}

		return containers;
	};

	const dataTransferHasFiles = (dt: DataTransfer | null): boolean => !!dt?.types?.includes('Files');

	const onChatPanelDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
		if (!dataTransferHasFiles(e.dataTransfer)) {
			return;
		}
		e.preventDefault();
		dropDepthRef.current += 1;
		setChatPanelFileDragOver(true);
	};

	const onChatPanelDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
		if (!dataTransferHasFiles(e.dataTransfer)) {
			return;
		}
		e.preventDefault();
		dropDepthRef.current = Math.max(0, dropDepthRef.current - 1);
		if (dropDepthRef.current === 0) {
			setChatPanelFileDragOver(false);
		}
	};

	const onChatPanelDragOver = (e: React.DragEvent<HTMLDivElement>) => {
		if (!dataTransferHasFiles(e.dataTransfer)) {
			return;
		}
		e.preventDefault();
		e.dataTransfer.dropEffect = 'copy';
	};

	const onChatPanelDrop = (e: React.DragEvent<HTMLDivElement>) => {
		if (!dataTransferHasFiles(e.dataTransfer)) {
			return;
		}
		e.preventDefault();
		dropDepthRef.current = 0;
		setChatPanelFileDragOver(false);
		const files = Array.from(e.dataTransfer.files ?? []).filter((f) => f.size > 0);
		if (files.length === 0) {
			return;
		}
		void onChatPanelDropFiles(files);
	};

	const onChatPanelDropCapture = (e: React.DragEvent<HTMLDivElement>) => {
		if (!dataTransferHasFiles(e.dataTransfer)) {
			return;
		}
		dropDepthRef.current = 0;
		setChatPanelFileDragOver(false);
	};

	// info 侧边对话选区浮层：宿主注入任一回调才启用；浮层经 portal 挂当前窗口根容器
	const sideSelectionEnabled = onAskInSideConversation != null || onAddSelectionToComposer != null;
	const sideSelection = useSideSelectionPopover(messagesViewportRef);
	/** 浮层两项文案（i18n 由宿主 t 注入） */
	const sideSelectionLabels = useMemo(
		() => ({
			sendToMain: t('sideConversation.sendToMain'),
			askInSide: t('sideConversation.askInSide'),
		}),
		[t]
	);
	/** 浮层「发送到主对话」：收敛浮层后把选中文本交给宿主填入主输入框 */
	const handleSelectionAddToComposer = useCallback(
		(selectedText: string, messageId: string | null): void => {
			sideSelection.close();
			onAddSelectionToComposer?.(selectedText, messageId);
		},
		[sideSelection, onAddSelectionToComposer]
	);
	/** 浮层「在侧边对话中提问」：按消息 id 定位落库消息交给宿主，缺失时退化为纯文本快照 */
	const handleSelectionAskInSide = useCallback(
		(selectedText: string, messageId: string | null): void => {
			sideSelection.close();
			if (!onAskInSideConversation) {
				return;
			}
			const anchored = messageId
				? persistedMessages.find((m) => m.id === messageId)
				: undefined;
			onAskInSideConversation(
				anchored ?? { role: 'assistant', content: selectedText },
				messageId
			);
		},
		[sideSelection, persistedMessages, onAskInSideConversation]
	);
	/** 选区浮层节点（fixed 定位 portal，无选区/未启用时不渲染） */
	const sideSelectionPopoverEl =
		sideSelectionEnabled && sideSelection.popover ? (
			<SideMessageSelectionPopover
				anchorRect={sideSelection.popover.anchorRect}
				selectedText={sideSelection.popover.selectedText}
				anchorMessageId={sideSelection.popover.anchorMessageId}
				labels={sideSelectionLabels}
				onAddToComposer={handleSelectionAddToComposer}
				onAskInSide={handleSelectionAskInSide}
				onClose={sideSelection.close}
			/>
		) : null;

	const messagesEl = hasConversation ? (
		<div className="ref-messages" ref={messagesViewportRef} onScroll={onMessagesScroll}>
			<div
				key={`messages-track-${conversationRenderKey}`}
				className="ref-messages-track"
				ref={messagesTrackRef}
			>
				{!allHistoryRendered ? (
					<div
						ref={messagesTopSentinelRef}
						className="ref-messages-top-sentinel"
						aria-hidden
					/>
				) : null}
				{renderTurnContainers()}
				{composerMode === 'team' && messagesThreadId ? (
					<TeamBoardStrip threadId={messagesThreadId} refreshKey={displayMessages.length} />
				) : null}
				{/* info 官方 conversation.chat.flow 槽（第四轮 P1）：消息流容器尾部插件扩展面（hoc 语义层叠） */}
				<PluginSlotOutlet slotId="conversation.chat.flow" context={chatSlotContext} />
				{/* info 编码 CLI ACP 流式区（T22：内部订阅 acpStreamStore，无草稿时整块不渲染） */}
				<AgentChatAcpStream />
				{/* info 编码 CLI ACP 回合卡死提示条（无提示不渲染；提供强制停止逃生入口） */}
				<AgentChatAcpStallBanner />
				{/* info 编码 CLI ACP 权限内联卡（T25：挂起权限四选项应答，订阅 acpStreamStore，无挂起不渲染） */}
				<AgentChatAcpPermissionCard />
				<AgentChatAcpElicitationCard />

				{/* info 编码 CLI ACP 消息队列栏（T27：回合中入队消息编辑/删除/清空，订阅 acpStreamStore，队列为空不渲染） */}
				<AgentChatAcpQueueBar />
			</div>
		</div>
	) : null;

	/** 消息区 + 左侧用户轮次时间轴：agent-center 与 editor-rail 共用同一包裹层（超过门槛轮次才展示） */
	const messagesWithTimeline =
		hasConversation && timelineTurns.length > TURN_TIMELINE_MIN_TURNS ? (
			<div className="ref-chat-timeline-wrap">
				<TurnTimeline
					turns={timelineTurns}
					activeIndex={stickyUserIndex}
					onSelect={jumpToUserTurn}
				/>
				{messagesEl}
			</div>
		) : (
			messagesEl
		);

	/** 面板头部扩展：仅宿主扩展，无扩展时不产生节点（会话信息入口已移入助手消息操作栏） */
	const headerExtraSlot =
		headerExtra != null ? <div className="ref-chat-header-extra">{headerExtra}</div> : null;
	/** 消息区上方条：宿主未传时不产生任何节点 */
	const aboveMessagesSlot = aboveMessages != null ? (
		<div className="ref-chat-above-messages">{aboveMessages}</div>
	) : null;

	// info 面板内模型浮层：锚点按当前胶囊槽位选择，浮层挂载到 .yuna-scope
	const modelPickerOverlay = modelPickerEnabled ? (
		<ModelPickerPopover
			open={sharedComposerProps.modelPickerOpen}
			anchorRef={
				modelPickerAnchorSlot === 'hero'
					? sharedComposerProps.modelPillHeroRef
					: modelPickerAnchorSlot === 'inline'
						? sharedComposerProps.modelPillInlineRef
						: sharedComposerProps.modelPillBottomRef
			}
			items={modelPickerItems}
			selectedId={defaultModel}
			emptyHint={t('app.noModelSelected')}
			saving={sharedComposerProps.modelSaving === true}
			onSelectModel={handleModelPickerSelect}
			onClose={handleModelPickerClose}
			modelOptions={modelOptions}
		/>
	) : null;

	// info 语音讨论模态（brief-ready 经 onBriefReady 落当前线程消息流；initialResume 供「继续讨论」跳过引导页；
	// info I3：resume 命中 brief-ready 会话时模态内嵌 Brief 卡，onSendText 供卡上确认注入进主对话流）
	const voiceDiscussionElement = (
		<VoiceDiscussionModal
			open={voiceDiscussionOpen}
			onClose={closeVoiceDiscussion}
			onBriefReady={handleVoiceBriefReady}
			initialResume={voiceDiscussionResume}
			onSendText={sendTextToModel}
			onDiscussionRemoved={handleVoiceBriefRemoved}
		/>
	);

	const editorRailHeroComposer =
		isEditorRail && !hasConversation ? (
			<ChatComposer
				{...sharedComposerProps}
				{...composerOverlaysComposerProps}
				{...modelPickerComposerProps}
				composerScope={composerScope}
				slot="hero"
				sessionId={messagesThreadId ?? undefined}
				variant="editor-hero"
				canSendReady={composerSendReady}
				showGitBranchRow
				senderPrefix={senderPrefix}
				footer={footer}
				slotContext={chatSlotContext}
				onOpenVoiceDiscussion={openVoiceDiscussion}
			/>
		) : null;

	const editorContextStrip = isEditorRail ? (
		<div className="ref-editor-rail-context-strip">
			<IconDoc className="ref-context-icon" />
			<span className="ref-editor-rail-context-local">{t('app.editorChatContextLocal')}</span>
			<IconChevron className="ref-editor-rail-context-chev" aria-hidden />
			<span className="ref-editor-rail-context-path" title={workspace ?? undefined}>
				{workspace ? workspaceBasename : t('app.noWorkspace')}
			</span>
			{/* info 编码 CLI ACP 会话徽标（T23：内部订阅 store，无绑定会话不渲染） */}
			<AgentChatAcpBadge />
			{/* info 官方 conversation.hero.workspace 槽（第四轮 P1）：hero 工作区条插件扩展面（list） */}
			<PluginSlotOutlet slotId="conversation.hero.workspace" context={chatSlotContext} />
			<PluginSlotGroup
				slotIds={[
					'conversation.hero.frame',
					'conversation.hero.brand.mark',
					'conversation.hero.agentPreset',
					'conversation.hero.options',
					'conversation.hero.workspace.directoryFlow',
					'conversation.hero.workspace.mark',
					'conversation.view',
					'conversation.session',
					'main.conversation',
				]}
				context={chatSlotContext}
			/>
		</div>
	) : null;

	// info 回退面板：仅在轮次动作打开时挂载，确认后由 hook 落库并弹撤销提示
	const rewindOverlay = rewindSession.panel ? (
		<RewindPanel
			messages={displayMessages}
			startIndex={rewindSession.panel.startIndex}
			t={t}
			busy={rewindSession.busy}
			graph={rewindSession.graph}
			graphLoading={rewindSession.graphLoading}
			onConfirm={(index, messageId) => void rewindSession.confirm(index, messageId)}
			onCancel={rewindSession.close}
		/>
	) : null;

	const sharedOverlays = (
		<>
			{/* info 面板内 Composer 浮层：仅在宿主开启能力时装配（IDE 由 AppShellOverlays 承载） */}
			{composerOverlaysEnabled ? (
				<ComposerOverlaysMount
					apiRef={composerOverlaysApiRef}
					slot={plusMenuAnchorSlot}
					plusMenuOpen={sharedComposerProps.plusMenuOpen}
					setPlusMenuOpen={sharedComposerProps.setPlusMenuOpen}
					composerMode={composerMode}
					onSelectMode={composerOverlays?.onSelectMode}
					disabledModes={composerOverlays?.disabledModes}
					knowledgeBases={composerOverlays?.knowledgeBases}
					webSearch={composerOverlays?.webSearch}
					onToggleWebSearch={composerOverlays?.onToggleWebSearch}
					setComposerSegments={scopedComposer.setMain}
					setInlineResendSegments={scopedComposer.setInline}
					composerRichHeroRef={sharedComposerProps.composerRichHeroRef}
					composerRichBottomRef={sharedComposerProps.composerRichBottomRef}
					composerRichInlineRef={sharedComposerProps.composerRichInlineRef}
					plusAnchorHeroRef={sharedComposerProps.plusAnchorHeroRef}
					plusAnchorBottomRef={sharedComposerProps.plusAnchorBottomRef}
					plusAnchorInlineRef={sharedComposerProps.plusAnchorInlineRef}
					onOpenFile={onOpenWorkspaceFile}
				/>
			) : null}
			{/* 提问卡独立渲染：用户输入卡/计划提问卡不再与审批卡互斥，防审批在场时提问弹框被永久压制 */}
			{hasConversation && planQuestion && (composerMode === 'plan' || composerMode === 'team') ? (
				<PlanQuestionDialog
					question={planQuestion}
					onSubmit={onPlanQuestionSubmit}
					onSkip={onPlanQuestionSkip}
				/>
			) : null}
			{hasConversation && userInputRequest && !cuaApprovalPending ? (
				<AskFormDialog
					request={userInputRequest}
					onSubmit={async (submission) => {
						await onUserInputSubmit(submission);
					}}
					askReadAloud={dividerAgentCustomization.askReadAloud === true}
				/>
			) : null}

			{wizardPending?.kind === 'create-skill' ? (
				<SkillScopeDialog
					workspaceOpen={!!workspace}
					onCancel={() => setWizardPending(null)}
					onConfirm={(scope) => {
						const p = wizardPending;
						setWizardPending(null);
						if (p?.kind === 'create-skill') {
							void executeSkillCreatorSend(scope, p);
						}
					}}
				/>
			) : null}
			{wizardPending?.kind === 'create-rule' ? (
				<RuleWizardDialog
					onCancel={() => setWizardPending(null)}
					onConfirm={(ruleScope, globPattern) => {
						const p = wizardPending;
						setWizardPending(null);
						if (p?.kind === 'create-rule') {
							void executeRuleWizardSend(ruleScope, globPattern, p);
						}
					}}
				/>
			) : null}
			{wizardPending?.kind === 'create-subagent' ? (
				<SubagentScopeDialog
					workspaceOpen={!!workspace}
					onCancel={() => setWizardPending(null)}
					onConfirm={(scope) => {
						const p = wizardPending;
						setWizardPending(null);
						if (p?.kind === 'create-subagent') {
							void executeSubagentWizardSend(scope, p);
						}
					}}
				/>
			) : null}

			<AgentMistakeLimitDialog
				open={mistakeLimitRequest !== null}
				payload={mistakeLimitRequest}
				onContinue={() => void respondMistakeLimit('continue')}
				onStop={() => void respondMistakeLimit('stop')}
				onSendHint={(hint) => void respondMistakeLimit('hint', hint)}
				title={t('agent.mistakeLimit.title')}
				body={
					mistakeLimitRequest
						? t('agent.mistakeLimit.body', {
								count: mistakeLimitRequest.consecutiveFailures,
								threshold: mistakeLimitRequest.threshold,
							})
						: ''
				}
				continueLabel={t('agent.mistakeLimit.continue')}
				stopLabel={t('agent.mistakeLimit.stop')}
				hintFieldLabel={t('agent.mistakeLimit.hintField')}
				sendHintLabel={t('agent.mistakeLimit.sendHint')}
				hintPlaceholder={t('agent.mistakeLimit.hintPlaceholder')}
			/>

			<AgentFirstChunkGateDialog
				open={firstChunkGateRequest !== null}
				payload={firstChunkGateRequest}
				onContinue={() => void respondFirstChunkGate('continue')}
				onStop={() => void respondFirstChunkGate('stop')}
				title={t('agent.firstChunkGate.title')}
				body={t('agent.firstChunkGate.body')}
				continueLabel={t('agent.firstChunkGate.continue')}
				stopLabel={t('agent.firstChunkGate.stop')}
			/>

			{isEditorRail &&
			hasConversation &&
			agentPlanEffectivePlan &&
			composerMode === 'plan' &&
			!editorPlanReviewDismissed ? (
				<PlanReviewPanel
					plan={agentPlanEffectivePlan}
					planFileDisplayPath={planFileRelPath ?? planFilePath}
					initialBuildModelId={defaultModel}
					modelItems={modelPickerItems}
					planBuilt={planReviewIsBuilt}
					buildDisabled={awaitingReply}
					onBuild={onPlanBuild}
					onClose={onPlanReviewClose}
					onTodoToggle={onPlanTodoToggle}
				/>
			) : null}
			{modelPickerOverlay}
			{rewindOverlay}
			<StatusToastHost />
		</>
	);

	const commandStack = (
		<div className="ref-command-stack">
			{/* info 官方 conversation.input.permission / conversation.approval.card / detail 槽（第四轮 P1）：
			        权限审批区插件扩展面（card/detail 按官方语义由插件按 owner 认领） */}
			<PluginSlotOutlet slotId="conversation.approval.card" context={chatSlotContext} />
			<PluginSlotOutlet slotId="conversation.approval.detail" context={chatSlotContext} />
			<PluginSlotOutlet slotId="conversation.input.permission" context={chatSlotContext} />
			{toolApprovalRequest ? (
				<ToolApprovalInlineCard
					payload={toolApprovalRequest}
					onAllow={(scope) => void respondToolApproval(true, scope)}
					onDeny={() => void respondToolApproval(false)}
					onDenyWithMessage={
						sendTextToModel ? handleToolApprovalDenyWithMessage : undefined
					}
					idleTimeoutMs={toolApprovalIdleTimeoutMs}
					// info shell 类工具（run_command/terminal/旧 Bash）展示命令审批标题；
					// info mcp__ 前缀为 MCP 工具调用审批；debug 为调试操作审批；其余为写入审批
					title={
						['Bash', 'run_command', 'terminal'].includes(toolApprovalRequest.toolName)
							? t('agent.toolApproval.titleShell')
							: toolApprovalRequest.toolName === 'debug'
								? t('agent.toolApproval.titleDebug')
								: toolApprovalRequest.toolName.startsWith('mcp__')
									? t('agent.toolApproval.titleMcp')
									: t('agent.toolApproval.titleWrite')
					}
					// info 子任务审批在标题下标注来源（含任务 id），与主轮审批区分
					subtitle={
						toolApprovalRequest.agentId
							? `${t('agent.approvalFromSubTask')}（${toolApprovalRequest.agentId}）`
							: undefined
					}
					allowLabel={t('agent.toolApproval.allow')}
					denyLabel={t('agent.toolApproval.deny')}
					allowAlwaysLabel={t('agent.toolApproval.allowAlways')}
					onAllowAlways={onAllowAlwaysToolApproval}
				/>
			) : null}
			{cfgApprovalRequest ? (
				<CfgApprovalCard
					payload={cfgApprovalRequest}
					onDecision={(decision) => void respondCfgApproval(decision)}
					loading={cfgApprovalSubmitting}
				/>
			) : null}
			{hasConversation ? (
				<div
					className={`ref-scroll-jump-anchor ${showScrollToBottomButton ? 'is-visible' : ''}`}
					aria-hidden={!showScrollToBottomButton}
				>
					<button
						type="button"
						className="ref-scroll-jump-btn"
						tabIndex={showScrollToBottomButton ? 0 : -1}
						title={t('app.jumpToLatest')}
						aria-label={t('app.jumpToLatest')}
						onClick={() =>
							scrollMessagesToBottom('smooth', {
								protectActivePreflight: false,
								manual: true,
							})
						}
					>
						<IconArrowDown className="ref-scroll-jump-btn-icon" />
					</button>
				</div>
			) : null}
			{!isEditorRail ? agentPlanSummaryCard : null}
			{/* info 目标状态条：无 goal 时不占位 */}
			<GoalStatusBar threadId={messagesThreadId ?? undefined} />
			{/* info 编码 CLI ACP 连接状态卡（对话框上方浮动：connecting/dormant/error 展示，active 不渲染；不依赖会话存在） */}
			<AgentChatAcpStatusCard />
			{hasConversation && renderedBottomTodos.length > 0 ? (
				<AgentBottomTodoPanel
					t={t}
					todos={renderedBottomTodos}
					planItems={agentPlanEffectivePlan?.todos}
					isCollapsed={bottomTodoCollapsed}
					onToggle={toggleBottomTodoCollapsed}
					layoutMode={bottomTodoLockedMode ?? 'overlay'}
					isLeaving={bottomTodoLeaving}
				/>
			) : null}
			{/* info 最近一步工具的一行摘要（位于用量行上方，小模型生成，失败静默） */}
			<AgentChatStepSummary />
			{/* info 编码 CLI ACP 上下文用量条（T22：内部订阅 store，缺数据整块隐藏） */}
			<AgentChatUsageBar />
			{/* info 官方 conversation.input.activity 槽（第四轮 P1）：输入框上方活动状态插件扩展面（list） */}
			<PluginSlotOutlet slotId="conversation.input.activity" context={chatSlotContext} />
			{hasConversation && bottomQueuePanel.visible ? (
				<AgentBottomQueuePanel
					t={t}
					items={bottomQueuePanel.items}
					paused={bottomQueuePanel.paused}
					isCollapsed={bottomQueuePanel.isCollapsed}
					onToggle={bottomQueuePanel.onToggle}
					layoutMode={bottomQueuePanel.layoutMode}
					isLeaving={bottomQueuePanel.isLeaving}
					busyKey={bottomQueuePanel.busyKey}
					onEdit={bottomQueuePanel.onEdit}
					onRemove={bottomQueuePanel.onRemove}
					onReorder={bottomQueuePanel.onReorder}
					onTerminateAndSend={bottomQueuePanel.onTerminateAndSend}
					onTogglePause={bottomQueuePanel.onTogglePause}
				/>
			) : null}
			{/* info 常驻服务列表：仅在存在对话的会话展示（无对话的新会话不出现面板）；面板内部再按能力开关决定是否展示 */}
			<ServiceListMount hasConversation={hasConversation} threadId={messagesThreadId ?? undefined} />
			{hasConversation || !isEditorRail ? (
				<PluginSlotOutlet
					slotId="conversation.composer"
					context={chatSlotContext}
					ownerProps={{
						sessionId: messagesThreadId ?? undefined,
						session: undefined,
						pendingInteraction,
					}}
					chainOptions={{
						overlay: true,
						fallback: (
							<ChatComposer
								{...sharedComposerProps}
								{...composerOverlaysComposerProps}
								{...modelPickerComposerProps}
								composerScope={composerScope}
								slot="bottom"
								canSendReady={composerSendReady}
								showGitBranchRow
								senderPrefix={senderPrefix}
								footer={footer}
								topSlot={composerTopSlot}
								slotContext={chatSlotContext}
								onOpenVoiceDiscussion={openVoiceDiscussion}
							/>
						),
					}}
				/>
			) : null}
		</div>
	);

	if (isEditorRail) {
		return (
			<>
				<div
					className={`ref-chat-drop-zone ${chatPanelFileDragOver ? 'is-file-drag-over' : ''}`}
					onDragEnter={onChatPanelDragEnter}
					onDragLeave={onChatPanelDragLeave}
					onDragOver={onChatPanelDragOver}
					onDropCapture={onChatPanelDropCapture}
					onDrop={onChatPanelDrop}
				>
					<div className="ref-editor-chat-body">
						{headerExtraSlot}
						{!hasConversation ? (
							<>
								{/* info 空状态贴底布局：上下文条居顶充当欢迎位，弹簧居中吸走剩余空间，hero 输入栏沉底（与主流 AI 聊天面板与有会话态一致） */}
								{editorContextStrip}
								{aboveMessagesSlot}
								<div className="ref-editor-rail-message-spring" aria-hidden />
								{editorRailHeroComposer}
							</>
						) : (
							<>
								{editorContextStrip}
								{aboveMessagesSlot}
								{messagesWithTimeline}
							</>
						)}
					</div>
					{sharedOverlays}
					{commandStack}
				</div>
				{sideSelectionPopoverEl}
				{voiceDiscussionElement}
				<PasteTextPreviewModal preview={pastePreview} t={t} onClose={() => setPastePreview(null)} />
			</>
		);
	}

	return (
		<>
			<div
				className={`ref-chat-drop-zone ${chatPanelFileDragOver ? 'is-file-drag-over' : ''}`}
				onDragEnter={onChatPanelDragEnter}
				onDragLeave={onChatPanelDragLeave}
				onDragOver={onChatPanelDragOver}
				onDropCapture={onChatPanelDropCapture}
				onDrop={onChatPanelDrop}
			>
				{headerExtraSlot}
				{aboveMessagesSlot}
				{messagesWithTimeline}
				{!hasConversation ? <div className="ref-hero-spacer" /> : null}
				{sharedOverlays}
				{commandStack}
			</div>
			{sideSelectionPopoverEl}
			{voiceDiscussionElement}
			<PasteTextPreviewModal preview={pastePreview} t={t} onClose={() => setPastePreview(null)} />
		</>
	);
});
