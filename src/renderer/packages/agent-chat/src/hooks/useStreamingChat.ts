import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type Dispatch,
	type MutableRefObject,
	type SetStateAction,
} from 'react';
import { setStreamingActiveVisible, streamingStore } from '../utils/streamingStore';
import {
	type OffThreadStreamDraft,
	ensureDraftHasLiveBlocks,
} from '../utils/streamInflightSnapshot';
import type { ComposerMode } from '../components/menus/ComposerPlusMenu';
import type { TeamSettings } from '../types/agentSettingsTypes';
import { userMessageToSegments, type ComposerSegment } from '../utils/composerSegments';
import { collectKnowledgeBaseIds, collectKnowledgeItemIds, partsToSegments, segmentsToParts, type UserMessagePart } from '../utils/messageParts';
import { enqueueChatQueueItemWithReceipt } from '../utils/queueIpc';
import { clampResendIndex } from '../utils/retryResend';
import {
	applyLiveAgentChatPayload,
	createEmptyLiveAgentBlocks,
	type LiveAgentBlocksState,
} from '../utils/liveAgentBlocks';
import type { UserModelEntry } from '../utils/modelCatalog';
import {
	type AgentPendingPatch,
	type ChatPlanExecutePayload,
	type ChatStreamPayload,
	type ThreadContextUsage,
	type TurnTokenUsage,
} from '../types/ipcTypes';
import type { AgentSessionSnapshot, AgentUserInputRequest } from '../types/agentSessionTypes';
import { parseQuestions, parsePlanDocument, toPlanMd, generatePlanFilename, type ParsedPlan, type PlanQuestion } from '../utils/planParser';
import { findTeamRolesMissingModels } from '../utils/teamModelValidation';
import { flattenAssistantTextPartsForSearch } from '../utils/agentStructuredMessage';
import { extractLastTodosFromContent } from '../utils/agentChatSegments';
import { overlayPlanTodoStatuses, type ExecutionTodoItem } from '../utils/planTodoOverlay';
import { clearPersistedAgentFileChanges } from '../utils/agentFileChangesPersist';
import { translateChatError, type TFunction } from '../i18n';
import type { ChatMessage, ChatMessageErrorInfo } from '../types/threadTypes';
import type { LoadMessagesOptions } from './useThreads';
import {
	normalizePlanDraftSubmission,
	planDraftToParsedPlan,
	planDraftToThreadPlan,
} from '../utils/planDraft';
import type { TeamModelValidationIssue } from '../utils/teamModelValidation';
// info 编码 CLI ACP 绑定类型（T20 发送分流数据源）
import type { CodeCliAcpBinding } from '../vendor/shared/types/codeCliAcp';
import type { ModelSpeedId } from '../vendor/shared/ai/modelSpeedCapability';
import { resolveSendModelIdWithSpeed } from '../utils/modelSpeedSend';
import type { AcpEventPayload } from '../vendor/shared/types/codeCliAcp';
// info ACP 流式适配器（T21：事件折叠纯函数）与外部 store（T22：订阅组件 useSyncExternalStore 消费）
import { applyAcpEvent } from '../utils/acpStreamAdapter';
import {
  clearAcpStreamEntry,
  commitAcpStreamEntry,
  getOrCreateAcpStreamEntry,
  readAcpStreamEntry,
  restoreAcpStreamSnapshot,
  setAcpTurnActive,
} from '../utils/acpStreamStore';
import { useCodeCliAcpDeleteSession } from '../apis/codeCliAcp';
import { clearLoopRunState, setLoopRunState } from './loopRunStore';
import { clearAutoRetryStatus, setAutoRetryStatus } from './autoRetryStore';
import { endRequestTrace, setRequestTrace } from './requestTraceStore';
import { readCleanseRunState, setCleanseRunState } from './cleanseRunStore';
import {
	completeCleanseSnapshot,
	createCleanseSnapshot,
	failCleanseSnapshot,
	reduceCleanseProgress,
} from '../utils/cleanseProgressCore';
import { applyDebugResultEvent, applyIdeDapStateEvent } from '../utils/debugStateStore';
// info ACP prompt 直连 nodeServer（绑定线程发送分流；不走 shell.invoke ide-chat RPC）
import { axiosInstance } from '../vendor/renderer/packages/ide/src/config/setupAxios';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

// info ACP 回合防御参数（T24）：15s 无活动判定超时；tick 周期 2s
const ACP_TURN_IDLE_TIMEOUT_MS = 15_000;
const ACP_DEFENSE_TICK_MS = 2_000;
// info STATE 对账最小间隔（ms）：挂死时避免每 2s 轮询（主进程看门狗负责自动中止）
const ACP_STATE_RECONCILE_MIN_MS = 30_000;
// info 中止请求超时（ms）：主进程繁忙或通道异常时不得无限等待，超时后按失败补偿
const ABORT_RPC_TIMEOUT_MS = 5_000;
// info 中止后等待终态回包的兜底时长（ms）：超过后仍无 done/error 则本地摘除路由并回读消息
const ABORT_TERMINAL_FALLBACK_MS = 8_000;

/** 为同步请求附加超时（超时即 reject，不阻塞本地状态收敛） */
function withInvokeTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		let settled = false;
		const timer = window.setTimeout(() => {
			if (settled) {
				return;
			}
			settled = true;
			reject(new Error('invoke-timeout'));
		}, timeoutMs);
		promise.then(
			(value) => {
				if (settled) {
					return;
				}
				settled = true;
				window.clearTimeout(timer);
				resolve(value);
			},
			(error: unknown) => {
				if (settled) {
					return;
				}
				settled = true;
				window.clearTimeout(timer);
				reject(error);
			}
		);
	});
}

export type StreamingToast = {
	key: number;
	ok: boolean;
	text: string;
	threadId?: string;
	agentId?: string;
	/** job_settled 附带：点击后滚动定位消息流内对应投递卡（data-job-id） */
	jobId?: string;
} | null;

export type DshStreamingSubmission = {
	requestId: string;
	accepted(itemId?: string): void;
	failed(error?: string): void;
};

export type StreamingSendOptions = {
	threadId?: string;
	/** DSH 插件提交回执；IDE 消息落库仍由现有队列与聊天链路负责。 */
	dshSubmission?: DshStreamingSubmission;
	modeOverride?: ComposerMode;
	modelIdOverride?: string;
	planExecute?: ChatPlanExecutePayload;
	planBuildPathKey?: string;
	/** 结构化消息 parts（v2 schema）。传入时主进程以 parts 为准（图片等附件在此承载元数据）。 */
	segments?: ComposerSegment[];
	/** 本轮联网开关：缺省维持现状，显式 false 时本轮禁用联网工具 */
	webSearch?: boolean;
	/**
	 * 跳过模型门校验：终端 claude/opencode 由主进程 ACP 路由承接，
	 * 不依赖 yuna 模型；置 true 时无模型也可发送。
	 */
	skipModelCheck?: boolean;
};

export type StreamingSendRuntime = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	currentId: string | null;
	setCurrentId: (id: string) => void;
	loadMessages: (
		threadId: string,
		onLoad?: (
			msgs: ChatMessage[],
			threadId: string,
			extra?: {
				teamSession?: unknown;
				teamTurns?: unknown;
				agentSession?: unknown;
				codeCliAcpBinding?: unknown;
			}
		) => void,
		opts?: LoadMessagesOptions,
	) => Promise<unknown>;
	refreshThreads: () => Promise<unknown> | void;
	restoreAgentSession: (threadId: string, snapshot: AgentSessionSnapshot | null | undefined) => void;
	defaultModel: string;
	/** 当前线程的会话级模型覆盖（空 = 回落全局默认；与外层发送解析链保持同口径） */
	currentThreadModelId: string;
	/** per-model 速度档（模型选择器写入；发送时拼接到条目 id 尾部，主进程解析为服务等级） */
	speedByModelId?: Record<string, ModelSpeedId>;
	composerMode: ComposerMode;
	/** composer 知识库选择器当前选中的知识库 id（随 chat:send / queue:enqueue 透传注入 system 上下文） */
	selectedKnowledgeBaseIds?: number[];
	teamSettings?: TeamSettings;
	modelEntries: UserModelEntry[];
	resendFromUserIndex: number | null;
	setResendFromUserIndex: Dispatch<SetStateAction<number | null>>;
	/** 编辑重发的稳定消息 id（后端优先按 id 定位；缺省回退索引） */
	resendMessageId: string | null;
	setResendMessageId: Dispatch<SetStateAction<string | null>>;
	setInlineResendSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
	setComposerSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
	setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
	/** 绑定当前消息列表所属线程（乐观追加/错误行落位后补齐，防 currentId 与 messagesThreadId 长期不一致） */
	setMessagesThreadId: (threadId: string) => void;
	/** 消息列表归属线程读取 ref（编辑重发按显示列表所属线程定位，防 currentId 错位打到不存在的会话） */
	messagesThreadIdRef?: MutableRefObject<string | null>;
	setStreamingThinking: Dispatch<SetStateAction<string>>;
	clearStreamingToolPreviewNow: () => void;
	resetLiveAgentBlocks: () => void;
	beginStream: (threadId: string) => number;
	resetStreamingSession: (options?: { clearThread?: boolean }) => void;
	clearInFlightIpcRouting: (threadId?: string | null) => void;
	/** 多线程并行的 in-flight 路由表：每线程独立登记，互不覆盖 */
	ipcInFlightChatThreadIdRef: MutableRefObject<Set<string>>;
	/** 每线程独立的流式 nonce（chat:send 回包核对；单值会让并行轮互相丢弃事件） */
	ipcStreamNonceRef: MutableRefObject<Map<string, number>>;
	offThreadStreamDraftsRef: MutableRefObject<Record<string, OffThreadStreamDraft>>;
	flashComposerAttachErr: (msg: string) => void;
	/** 发送前置守卫横幅提示（缺省回落 flashComposerAttachErr）：宿主注入纯提示，避免无用户消息的孤儿失败气泡 */
	flashBanner?: (msg: string) => void;
	t: TFunction;
	clearAgentReviewForThread: (threadId: string) => void;
	clearRootUserInputRequest: (threadId?: string | null) => void;
	startTeamSession: (threadId: string, userRequest: string) => void;
	clearPlanQuestion: () => void;
	clearMistakeLimitRequest: () => void;
	planBuildPendingMarkerRef: MutableRefObject<{ threadId: string; pathKey: string } | null>;
	setAwaitingReply: Dispatch<SetStateAction<boolean>>;
	setStreamingThreadId: Dispatch<SetStateAction<string | null>>;
	/** 当前正在流式回复的线程 id（中止目标优先取它，避免「显示等待的线程 ≠ 被中止线程」） */
	streamingThreadId: string | null;
	/** 「回合已结束、仅剩后台任务」标记写入器（渲染语义与「正在生成」分离） */
	markAwaitingAsyncWork: (threadId: string, value: boolean) => void;
	streamStartedAtRef: MutableRefObject<number | null>;
	/** 编码 CLI ACP 绑定表（T20 发送分流：threadId → binding；AppMainWorkspace 随 loadMessages/选择回调维护；缺省视为无绑定） */
	codeCliAcpBindingsRef?: MutableRefObject<Record<string, CodeCliAcpBinding>>;
};

export type StreamingSubscriptionRuntime = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	composerMode: ComposerMode;
	streamThreadRef: MutableRefObject<string | null>;
	/** 多线程并行的 in-flight 路由表：每线程独立登记，互不覆盖 */
	ipcInFlightChatThreadIdRef: MutableRefObject<Set<string>>;
	/** 每线程独立的流式 nonce（chat:send 回包核对；单值会让并行轮互相丢弃事件） */
	ipcStreamNonceRef: MutableRefObject<Map<string, number>>;
	offThreadStreamDraftsRef: MutableRefObject<Record<string, OffThreadStreamDraft>>;
	streamingToolPreviewClearTimerRef: MutableRefObject<number | null>;
	setStreamingToolPreview: Dispatch<
		SetStateAction<{ name: string; partialJson: string; index: number } | null>
	>;
	setLiveAssistantBlocks: Dispatch<SetStateAction<LiveAgentBlocksState>>;
	markFirstToken: () => void;
	setStreaming: Dispatch<SetStateAction<string>>;
	setStreamingThinking: Dispatch<SetStateAction<string>>;
	/** 续跑轮进行态恢复（async_job_update 重挂路由时置回等待/流式线程标识） */
	setAwaitingReply: Dispatch<SetStateAction<boolean>>;
	setStreamingThreadId: Dispatch<SetStateAction<string | null>>;
	/** 「回合已结束、仅剩后台任务」标记写入器（按线程） */
	markAwaitingAsyncWork: (threadId: string, value: boolean) => void;
	/** 通用续跑流内提示写入器（按线程；续跑轮开始时置位，done 时清除；缺省时跳过提示） */
	setContinuationNoticeByThread?: Dispatch<
		SetStateAction<Record<string, { round: number; maxRounds: number; reason: string }>>
	>;
	setToolApprovalRequest: Dispatch<
		SetStateAction<{
			approvalId: string;
			toolName: string;
			command?: string;
			path?: string;
			/** 可读动作摘要（能力工具等无命令/路径形态的工具在审批卡展示） */
			detail?: string;
			/** 子任务审批标识（存在时弹窗标注「来自子任务」） */
			agentId?: string;
		} | null>
	>;
	setCfgApprovalRequest: Dispatch<
		SetStateAction<{
			approvalId: string;
			path: string;
			previous: string;
			value: string;
			save: boolean;
			shadowedBy?: string;
		} | null>
	>;
	setRootUserInputRequest: (threadId: string, request: AgentUserInputRequest | null) => void;
	/** 按请求 id 精确撤卡（主进程提问门落定/中止事件驱动；缺省回落整线程清空） */
	dismissRootUserInputRequest?: (threadId: string, requestId: string) => void;
	clearRootUserInputRequest: (threadId?: string | null) => void;
	setPlanQuestion: Dispatch<SetStateAction<PlanQuestion | null>>;
	setPlanQuestionRequestId: Dispatch<SetStateAction<string | null>>;
	setMistakeLimitRequest: Dispatch<
		SetStateAction<{ recoveryId: string; consecutiveFailures: number; threshold: number } | null>
	>;
	/** 首包预警决策请求写入器（主进程 120s 预警到点下发；仅当前线程弹窗） */
	setFirstChunkGateRequest: Dispatch<
		SetStateAction<{ gateId: string; warnMs: number; terminateMs: number } | null>
	>;
	t: TFunction;
	showTransientToast: (
		ok: boolean,
		text: string,
		durationMs?: number,
		extra?: { threadId?: string; agentId?: string; jobId?: string }
	) => void;
	restoreAgentSession: (threadId: string, snapshot: AgentSessionSnapshot | null | undefined) => void;
	recordThoughtSeconds: (threadId: string, fallbackSeconds: number) => number;
	setLastTurnUsage: Dispatch<SetStateAction<TurnTokenUsage | null>>;
	/** 主进程权威上下文用量按线程登记（计量条优先消费；未下发时回退本地估算） */
	setThreadContextUsage: Dispatch<SetStateAction<Record<string, ThreadContextUsage>>>;
	resetStreamingSession: (options?: { clearThread?: boolean }) => void;
	clearStreamingToolPreviewNow: () => void;
	resetLiveAgentBlocks: () => void;
	setFileChangesDismissed: Dispatch<SetStateAction<boolean>>;
	setDismissedFiles: Dispatch<SetStateAction<Set<string>>>;
	planBuildPendingMarkerRef: MutableRefObject<{ threadId: string; pathKey: string } | null>;
	currentIdRef: MutableRefObject<string | null>;
	setExecutedPlanKeys: Dispatch<SetStateAction<string[]>>;
	setAgentReviewPendingByThread: Dispatch<SetStateAction<Record<string, AgentPendingPatch[]>>>;
	setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
	/** 绑定当前消息列表所属线程（done/error 收尾追加正文后补齐，防 currentId 与 messagesThreadId 长期不一致） */
	setMessagesThreadId: (threadId: string) => void;
	setParsedPlan: Dispatch<SetStateAction<ParsedPlan | null>>;
	/** 回合结束回写：把执行态 TodoWrite 状态叠加进计划态并持久化 */
	reconcilePlanFromExecutionTodos: (execTodos: readonly ExecutionTodoItem[] | null) => void;
	setPlanFilePath: Dispatch<SetStateAction<string | null>>;
	setPlanFileRelPath: Dispatch<SetStateAction<string | null>>;
	loadMessages: (
		threadId: string,
		onLoad?: (
			msgs: ChatMessage[],
			threadId: string,
			extra?: {
				teamSession?: unknown;
				teamTurns?: unknown;
				agentSession?: unknown;
				codeCliAcpBinding?: unknown;
			}
		) => void,
		opts?: LoadMessagesOptions,
	) => Promise<unknown>;
	refreshThreads: () => Promise<unknown> | void;
	applyTeamPayload: (payload: ChatStreamPayload) => void;
	/** 漂移同步：主进程 team_session_sync 推送消费（仅挂起提案 id 不一致时重建，防陈旧审批卡） */
	syncTeamSessionIfDrifted: (
		threadId: string,
		snapshot: import('../hooks/teamSessionTypes').TeamSessionSnapshot | null | undefined
	) => void;
	markThreadUnread: (threadId: string) => void;
	/** 当前工作区根（plan:save 透传，计划文件优先落工作区 .yuna/plans 使 read_file 可达） */
	workspaceRoot: string | null;
	/** 编码 CLI ACP 绑定表（T21 事件 gen 门控初始值；与发送分流共用同一 ref） */
	codeCliAcpBindingsRef?: MutableRefObject<Record<string, CodeCliAcpBinding>>;
	/**
	 * 外部焦点登记同步（threads_focus_changed 定向推送消费）：
	 * 同步改写 currentIdRef 让后续门事件立即命中，并更新 currentId 状态
	 * 触发 loadMessages → 待决交互恢复（覆盖事件先于焦点同步到达的丢弃场景）
	 */
	applyExternalFocus: (threadId: string | null) => void;
	/** 待决交互兜底拉取（挂载时以当前线程调用一次；宿主幂等可重复执行） */
	recoverPendingInteractions: (threadId: string | null) => void;
};

function humanizeBuiltinExpertId(expertId: string): string {
	return String(expertId ?? '')
		.replace(/^builtin-/, '')
		.replace(/[_-]+/g, ' ')
		.trim();
}

function formatTeamModelValidationIssueLabel(
	issue: TeamModelValidationIssue,
	t: TFunction
): string {
	if (issue.kind === 'builtin_global') {
		return t('settings.team.builtinGlobalModel');
	}
	if (issue.kind === 'builtin_role') {
		return t('settings.team.builtinRoleModelIssue', {
			role: humanizeBuiltinExpertId(issue.expertId),
		});
	}
	return issue.role.name.trim() || t(`settings.team.role.${issue.role.roleType}`);
}

type ChatSendResultLike = {
	ok?: boolean;
	error?: string;
	/** 服务端错误信封（error 缺失时兜底读取 code/message） */
	code?: string;
	message?: string;
};

/** 聊天发送/重发失败文案映射（chat:send 与 chat:editResend 共用；aborted 由调用方先行处理） */
function chatSendErrorMessage(result: ChatSendResultLike | undefined, t: TFunction): string {
	const code = result?.error ?? result?.code;
	if (code === 'chat-in-flight') {
		return t('errors.chatInFlight');
	}
	if (code === 'thread-not-found') {
		return t('errors.threadNotFound');
	}
	if (code === 'resend-anchor-invalid') {
		return t('errors.resendAnchorInvalid');
	}
	if (code === 'no-model') {
		return t('app.noModelSelected');
	}
	if (code === 'no-window') {
		return t('app.chatSendFailedNoWindow');
	}
	const reason = code ?? result?.message;
	if (reason) {
		return t('app.chatSendFailedReason', { reason });
	}
	return t('app.chatSendFailed');
}

export type AdoptRunningTurnRuntime = {
	ipcInFlightChatThreadIdRef: MutableRefObject<Set<string>>;
	setAwaitingReply: Dispatch<SetStateAction<boolean>>;
	setStreamingThreadId: Dispatch<SetStateAction<string | null>>;
};

/** 会话快照存在 running 轮次时恢复「等待回复 / 流式线程 / in-flight 路由」（幂等；加载后对账复用） */
export function adoptRunningAgentTurn(
	threadId: string,
	snapshot: AgentSessionSnapshot | null | undefined,
	rt: AdoptRunningTurnRuntime,
): boolean {
	const hasRunning = Object.values(snapshot?.agents ?? {}).some(
		(agent) => agent.status === 'running',
	);
	if (!hasRunning) {
		return false;
	}
	// info 多线程并行：按线程登记路由，不覆盖其他进行中线程
	rt.ipcInFlightChatThreadIdRef.current.add(threadId);
	rt.setAwaitingReply(true);
	rt.setStreamingThreadId(threadId);
	return true;
}

export function useStreamingChat() {
	/**
	 * streaming 文本缓冲已迁至 streamingStore：每 token 不再触发 App 顶层重渲染，
	 * 仅 AgentChatPanel 及其子组件通过选择器订阅。
	 */
	const setStreaming = useMemo(() => streamingStore.setStreaming, []);
	const [awaitingReply, setAwaitingReply] = useState(false);
	/** 当前正在流式回复的线程 id；用于侧栏即时反馈，避免依赖主进程列表刷新延迟 */
	const [streamingThreadId, setStreamingThreadId] = useState<string | null>(null);
	/**
	 * 「回合已结束、只剩后台任务在跑」的线程标记：与「本回合正在生成」分离。
	 * 渲染层据此把等后台画成「后台任务运行中」而非「正在分析…」，发送键也不再被切成停止。
	 */
	const [awaitingAsyncWorkByThread, setAwaitingAsyncWorkByThread] = useState<Record<string, boolean>>({});
	/**
	 * 通用续跑提示（自动续跑轮次/原因）：主进程派发续跑轮前推送 `continuation_scheduled`，
	 * 渲染层据其在消息流尾部展示「自动续跑 N/M：原因」并保持停止可用；该轮 done 时清除。
	 */
	const [continuationNoticeByThread, setContinuationNoticeByThread] = useState<
		Record<string, { round: number; maxRounds: number; reason: string }>
	>({});
	/** 写入/清除某线程的「等后台任务」标记（幂等；值未变时保持引用稳定，避免无谓重渲染） */
	const markAwaitingAsyncWork = useCallback((threadId: string, value: boolean) => {
		setAwaitingAsyncWorkByThread((prev) => {
			if (value) {
				return prev[threadId] ? prev : { ...prev, [threadId]: true };
			}
			if (!prev[threadId]) {
				return prev;
			}
			const next = { ...prev };
			delete next[threadId];
			return next;
		});
	}, []);
	const [thoughtSecondsByThread, setThoughtSecondsByThread] = useState<Record<string, number>>({});
	const [subAgentBgToast, setSubAgentBgToast] = useState<StreamingToast>(null);

	const subAgentBgToastTimerRef = useRef<number | null>(null);
	const streamThreadRef = useRef<string | null>(null);
	/** 多线程并行的 in-flight 路由表：与主进程流式 IPC 路由，切工作区时勿清空，否则后台仍在跑但前端丢事件 */
	const ipcInFlightChatThreadIdRef = useRef<Set<string>>(new Set());
	/** 每线程独立的流式 nonce：beginStream 按线程递增，与主进程回包 streamNonce 核对，丢弃上一轮迟到的 done/error */
	const ipcStreamNonceRef = useRef<Map<string, number>>(new Map());
	const offThreadStreamDraftsRef = useRef<Record<string, OffThreadStreamDraft>>({});
	const streamStartedAtRef = useRef<number | null>(null);
	const firstTokenAtRef = useRef<number | null>(null);

	const clearToastTimer = useCallback(() => {
		if (subAgentBgToastTimerRef.current !== null) {
			window.clearTimeout(subAgentBgToastTimerRef.current);
			subAgentBgToastTimerRef.current = null;
		}
	}, []);

	const showTransientToast = useCallback(
		(ok: boolean, text: string, durationMs = 4200, extra?: { threadId?: string; agentId?: string; jobId?: string }) => {
			clearToastTimer();
			setSubAgentBgToast((prev) => ({
				key: (prev?.key ?? 0) + 1,
				ok,
				text,
				threadId: extra?.threadId,
				agentId: extra?.agentId,
				jobId: extra?.jobId,
			}));
			subAgentBgToastTimerRef.current = window.setTimeout(() => {
				setSubAgentBgToast(null);
				subAgentBgToastTimerRef.current = null;
			}, durationMs);
		},
		[clearToastTimer]
	);

	const beginStream = useCallback((threadId: string) => {
		streamThreadRef.current = threadId;
		// info 新轮开跑即摘掉「等后台任务」标记：该线程重新进入生成语义
		markAwaitingAsyncWork(threadId, false);
		// info 多线程并行：登记本线程路由，不影响其他线程的进行中路由
		ipcInFlightChatThreadIdRef.current.add(threadId);
		streamStartedAtRef.current = Date.now();
		firstTokenAtRef.current = null;
		streamingStore.setStreaming('');
		streamingStore.resetThinkingTick();
		setAwaitingReply(true);
		setStreamingThreadId(threadId);
		// info nonce 按线程独立递增：并行轮各自核对，互不覆盖
		const nextNonce = (ipcStreamNonceRef.current.get(threadId) ?? 0) + 1;
		ipcStreamNonceRef.current.set(threadId, nextNonce);
		return nextNonce;
	}, [markAwaitingAsyncWork]);

	const markFirstToken = useCallback(() => {
		if (firstTokenAtRef.current === null) {
			firstTokenAtRef.current = Date.now();
		}
	}, []);

	const computeThoughtSeconds = useCallback((fallbackSeconds: number) => {
		const start = streamStartedAtRef.current;
		const firstTokenAt = firstTokenAtRef.current;
		const end = Date.now();
		if (start !== null && firstTokenAt !== null) {
			return Math.max(0.1, (firstTokenAt - start) / 1000);
		}
		if (start !== null) {
			return Math.max(0.1, (end - start) / 1000);
		}
		return fallbackSeconds;
	}, []);

	const recordThoughtSeconds = useCallback(
		(threadId: string, fallbackSeconds: number) => {
			const thinkSec = computeThoughtSeconds(fallbackSeconds);
			setThoughtSecondsByThread((prev) => ({ ...prev, [threadId]: thinkSec }));
			return thinkSec;
		},
		[computeThoughtSeconds]
	);

	/**
	 * 切走前把当前可见流式缓冲快照到离屏草稿（正文/思考/live blocks/计时）。
	 * 供切回进行中会话时无损恢复，避免清空后只剩空「分析中」。
	 */
	const snapshotVisibleStreamToDraft = useCallback((threadId: string | null) => {
		if (!threadId || !ipcInFlightChatThreadIdRef.current.has(threadId)) {
			return;
		}
		streamingStore.flush();
		const existing = offThreadStreamDraftsRef.current[threadId];
		offThreadStreamDraftsRef.current[threadId] = {
			streaming: streamingStore.getStreaming(),
			streamingThinking: streamingStore.getStreamingThinking(),
			liveAssistantBlocks: structuredClone(streamingStore.getLiveAssistantBlocks()),
			startedAt: streamStartedAtRef.current ?? existing?.startedAt ?? null,
			firstTokenAt: firstTokenAtRef.current ?? existing?.firstTokenAt ?? null,
		};
	}, []);

	const resetStreamingSession = useCallback((options?: {
		clearThread?: boolean;
		/** 离开工作区/线程 id：切走前先快照可见缓冲，切回可无损恢复 */
		snapshotThreadId?: string | null;
	}) => {
		if (options?.clearThread !== false) {
			if (options?.snapshotThreadId) {
				snapshotVisibleStreamToDraft(options.snapshotThreadId);
			}
			streamThreadRef.current = null;
			// 刻意不清 ipcInFlightChatThreadIdRef：工作区切换时后台流可能仍在进行
		}
		streamStartedAtRef.current = null;
		firstTokenAtRef.current = null;
		setAwaitingReply(false);
		setStreamingThreadId(null);
		streamingStore.flush();
		streamingStore.setStreaming('');
		streamingStore.setStreamingThinking('');
		streamingStore.resetThinkingTick();
		if (options?.clearThread !== false) {
			// 切走工作区后清空可见工具块：目标工作区若无草稿可恢复则不应残留上一工作区块
			streamingStore.resetLiveBlocks();
		}
	}, [snapshotVisibleStreamToDraft]);

	const clearInFlightIpcRouting = useCallback((threadId?: string | null) => {
		if (threadId) {
			// info 精确清除指定线程的路由与 nonce（其余并行线程不受影响）
			ipcInFlightChatThreadIdRef.current.delete(threadId);
			ipcStreamNonceRef.current.delete(threadId);
			delete offThreadStreamDraftsRef.current[threadId];
		}
	}, []);

	// 思考秒数 tick：只在等待回复且尚无流式文本时跳动；驱动 streamingStore.thinkingTick，
	// 由 <LiveAssistantBubble> 等消费端订阅，不再触发 App 顶层重渲染。
	useEffect(() => {
		if (!awaitingReply) {
			return;
		}
		if (streamingStore.getStreaming().length > 0) {
			return;
		}
		const id = window.setInterval(() => {
			if (streamingStore.getStreaming().length > 0) {
				return;
			}
			streamingStore.incrementThinkingTick();
		}, 1000);
		return () => window.clearInterval(id);
	}, [awaitingReply]);

	useEffect(() => () => clearToastTimer(), [clearToastTimer]);

	// 流式发布档位门控：窗口隐藏/失焦降为 4fps，恢复可见/聚焦恢复 30fps 并立即发布滞留帧
	useEffect(() => {
		const sync = () => {
			setStreamingActiveVisible(document.visibilityState === 'visible' && document.hasFocus());
		};
		sync();
		document.addEventListener('visibilitychange', sync);
		window.addEventListener('blur', sync);
		window.addEventListener('focus', sync);
		return () => {
			document.removeEventListener('visibilitychange', sync);
			window.removeEventListener('blur', sync);
			window.removeEventListener('focus', sync);
		};
	}, []);

	return {
		setStreaming,
		awaitingReply,
		setAwaitingReply,
		streamingThreadId,
		setStreamingThreadId,
		awaitingAsyncWorkByThread,
		markAwaitingAsyncWork,
		continuationNoticeByThread,
		setContinuationNoticeByThread,
		thoughtSecondsByThread,
		setThoughtSecondsByThread,
		subAgentBgToast,
		showTransientToast,
		beginStream,
		markFirstToken,
		recordThoughtSeconds,
		resetStreamingSession,
		clearInFlightIpcRouting,
		streamThreadRef,
		ipcInFlightChatThreadIdRef,
		ipcStreamNonceRef,
		offThreadStreamDraftsRef,
		streamStartedAtRef,
		firstTokenAtRef,
	};
}

export function useStreamingChatControls(runtime: StreamingSendRuntime) {
	const runtimeRef = useRef(runtime);
	runtimeRef.current = runtime;
	const [, deleteAcpSession] = useCodeCliAcpDeleteSession();
	/** 中止后终态兜底定时器（线程 id → timer id） */
	const abortFallbackTimersRef = useRef<Map<string, number>>(new Map());

	useEffect(
		() => () => {
			for (const timer of abortFallbackTimersRef.current.values()) {
				window.clearTimeout(timer);
			}
			abortFallbackTimersRef.current.clear();
		},
		[]
	);

	const sendMessage = useCallback(async (text: string, opts?: StreamingSendOptions) => {
		const rt = runtimeRef.current;
		const targetThreadId = opts?.threadId ?? rt.currentId;
		const dshSubmission = opts?.dshSubmission;
		const acceptDshSubmission = (itemId?: string): void => {
			try { dshSubmission?.accepted(itemId); }
			catch (error) { console.error('[dsh-session] accepted receipt callback failed', error); }
		};
		const failDshSubmission = (error?: string): void => {
			try { dshSubmission?.failed(error); }
			catch (caught) { console.error('[dsh-session] failed receipt callback failed', caught); }
		};
		if (!rt.shell || !targetThreadId) {
			failDshSubmission('thread-not-found');
			return;
		}

		// info 发送模型解析：显式覆盖 > 会话记忆 > 全局默认（与外层发送校验同链，会话级选择不丢失）
		// info 三者均为字符串（空串合法），须用 || 而非 ??，否则空串会阻断全局默认回落
		const baseModelId = (
			opts?.modelIdOverride || rt.currentThreadModelId || rt.defaultModel
		).trim();
		// info 速度档拼接：per-message 后缀（@ 提及 chip）优先不覆盖；per-model 表命中时追加 `:<speed>`
		const effectiveModelId = resolveSendModelIdWithSpeed(baseModelId, rt.speedByModelId);
		// info 终端 ACP 通道自行解析模型：显式跳过时不因无 yuna 模型阻断发送
		if (!effectiveModelId && opts?.skipModelCheck !== true) {
			failDshSubmission('no-model-selected');
			(rt.flashBanner ?? rt.flashComposerAttachErr)(rt.t('app.noModelSelected'));
			return;
		}
		const effectiveMode = opts?.modeOverride ?? rt.composerMode;
		if (effectiveMode === 'team') {
			const missingRoles = findTeamRolesMissingModels(rt.teamSettings, rt.modelEntries);
			if (missingRoles.length > 0) {
				const roles = missingRoles
					.map((issue) => formatTeamModelValidationIssueLabel(issue, rt.t))
					.join('、');
				failDshSubmission('team-missing-role-models');
				(rt.flashBanner ?? rt.flashComposerAttachErr)(rt.t('team.sendMissingRoleModels', { roles }));
				return;
			}
		}

		const structuredParts: UserMessagePart[] | undefined = opts?.segments
			? segmentsToParts(opts.segments)
			: undefined;
		const partsPayload =
			structuredParts && structuredParts.length > 0 ? structuredParts : undefined;

		// info ACP 会话分流（T20/T24）：绑定线程发送直连 CODECLI_ACP_PROMPT，不经 openclaw chat:send/流式 nonce 链路；
		// info 队列由主进程 service 管理（回合中自动入队），无 pendingPrelude/stKnowledge 等结构化载荷
		const acpBinding = rt.codeCliAcpBindingsRef?.current[targetThreadId];
		if (acpBinding && effectiveMode !== 'team') {
			// DSH 提交只能由 IDE 的普通消息链路持久化，ACP 的独立存储不能冒充 DSH 证明。
			if (dshSubmission) {
				failDshSubmission('ide-session-acp-unsupported');
				return;
			}
			// info /session delete：关闭 ACP 会话并清空当前线程内容，线程保留为懒后继（不产生空壳）
			if (text.trim() === '/session delete') {
				rt.setComposerSegments([]);
				setAcpTurnActive(targetThreadId, false);
				rt.setAwaitingReply(false);
				rt.setStreamingThreadId(null);
				try {
					const res = await deleteAcpSession({ data: { threadId: targetThreadId } });
					const error = res.data?.data?.error;
					if (error) {
						(rt.flashBanner ?? rt.flashComposerAttachErr)(error.message || rt.t('app.codeCliAcpSendFailed'));
						return;
					}
					// info 清空本地流式草稿并从主进程重读消息（主进程已删除旧 JSONL/消息）
					clearAcpStreamEntry(targetThreadId);
					void rt.loadMessages(targetThreadId);
				} catch (error) {
					(rt.flashComposerAttachErr)(error instanceof Error ? error.message : String(error));
				}
				return;
			}
			// info text + 图片可用；文件/知识库等其余结构化引用显式拒绝（与主进程约束同口径）
			if (
				partsPayload &&
				partsPayload.some((p) => p.kind !== 'text' && p.kind !== 'image_ref')
			) {
				(rt.flashBanner ?? rt.flashComposerAttachErr)(rt.t('app.codeCliAcpTextOnly'));
				return;
			}
			// info 图片以工作区相对路径传给主进程读取并转 base64（避免渲染层大块 IPC）
			const acpImageBlocks = (partsPayload ?? [])
				.filter((p): p is Extract<UserMessagePart, { kind: 'image_ref' }> => p.kind === 'image_ref')
				.map((p) => ({ type: 'image' as const, path: p.relPath, mimeType: p.mimeType }));
			// info 1:1 参考语义（sendMessage 即返 turnId/msgId）：用户消息由主进程先行落库，
			// info 此处只收敛输入框/等待态；prompt 即返后 loadMessages 拉取落库消息上屏（单一来源不重复）
			rt.setComposerSegments([]);
			rt.setAwaitingReply(true);
			rt.setStreamingThreadId(targetThreadId);
			// info T24 防御：直发置位回合标记（15s 无活动 tick 负责超时收敛；正常收敛由 turn_finished 事件驱动）
			setAcpTurnActive(targetThreadId, true);
			try {
				const res = await axiosInstance.post(
					NodeIPCServerUrl.CodeCliAcpPrompt,
					{
						threadId: targetThreadId,
						blocks: [
							...(text.trim() ? [{ type: 'text' as const, text }] : []),
							...acpImageBlocks,
						],
					},
					// info 主进程即返 turnId/msgId（回合后台执行），无需长超时
					{ timeout: 30_000 },
				);
				const data = res.data as { turnId?: string; msgId?: string | null; error?: { message?: string } } | undefined;
				if (data?.error) {
					// info 主进程拒绝：必须复位等待态/回合态，否则 UI 停在「停止生成」
					setAcpTurnActive(targetThreadId, false);
					rt.setAwaitingReply(false);
					rt.setStreamingThreadId(null);
					rt.flashComposerAttachErr(data.error.message || rt.t('app.codeCliAcpSendFailed'));
					return;
				}
				// info 落库先行：prompt 即返后拉取消息（用户消息上屏；回复经事件流渲染、终结后随 loadMessages 入历史）
				void rt.loadMessages(targetThreadId);
			} catch (e) {
				// info 网络/通道异常同样复位（防等待态永久滞留）
				setAcpTurnActive(targetThreadId, false);
				rt.setAwaitingReply(false);
				rt.setStreamingThreadId(null);
				rt.flashComposerAttachErr(e instanceof Error ? e.message : String(e));
			}
			return;
		}

		// info 本轮选中的知识库（未选时为 undefined，避免向主进程传空数组噪声）
		// info 内联库 chip 与 + 菜单共用 selectedKnowledgeBaseIds；这里再合并 chip 派生值兜底
		const chipBaseIds = collectKnowledgeBaseIds(structuredParts) ?? [];
		const selectedBaseIds = Array.from(
			new Set([...(rt.selectedKnowledgeBaseIds ?? []), ...chipBaseIds])
		);
		const knowledgeBaseIds = selectedBaseIds.length > 0 ? selectedBaseIds : undefined;
		// info 本轮选中的知识库文档项（@ 文档 chip 派生，随同一链路透传）
		const knowledgeItemIds = collectKnowledgeItemIds(structuredParts);
		// info 本轮联网开关：仅显式布尔值进入载荷，缺省不新增字段
		const webSearchOption =
			opts?.webSearch !== undefined ? { webSearch: opts.webSearch } : {};

		// info 执行中发送改走「每会话等待队列」：不打断当前回合，队列在齐活后按序自动派发。
		// info 队列通道不可用时兜底沿用 steer 语义，保证功能不退化。
		if (
			rt.resendFromUserIndex === null &&
			effectiveMode !== 'team' &&
			rt.ipcInFlightChatThreadIdRef.current.has(targetThreadId)
		) {
			const enqueuedQueue = await enqueueChatQueueItemWithReceipt(rt.shell, {
				threadId: targetThreadId,
				...(dshSubmission ? { dshRequestId: dshSubmission.requestId } : {}),
				text,
				parts: partsPayload,
				mode: effectiveMode,
				modelId: effectiveModelId,
				planExecute: opts?.planExecute,
				knowledgeBaseIds, knowledgeItemIds,
				...webSearchOption,
			});
			if (enqueuedQueue) {
				acceptDshSubmission(enqueuedQueue.itemId);
				// info 入队成功：消息交由队列面板呈现，仅清空输入框，不乐观追加到消息流
				rt.setComposerSegments([]);
				return;
			}
			// info steer 兜底判定：本窗口持有该线程 in-flight 流且非 resend/team 时，用户消息并入「后续消息」队列：
			// 唤醒 run_command 前台等待提前转后台，当前轮结束后由空闲泵自动续跑（沿用通用 steer 语义）。
			// info 此分支不清 planQuestion / 审批卡等挂起交互（当前轮仍在跑，门前置语义不受影响）
			const steerResult = (await rt.shell.invoke(
				'chat:steer',
				targetThreadId,
				text,
				dshSubmission?.requestId,
			)) as
				| { ok?: boolean; error?: string }
				| undefined;
			if (steerResult?.ok) {
				acceptDshSubmission();
				// info 乐观追加但不 beginStream：当前轮事件路由（nonce/awaitingReply）保持原状；
				// 续跑轮派发时主进程推 async_job_update 事件，渲染层重挂路由并 loadMessages 对账
				rt.setComposerSegments([]);
				rt.setMessages((messages) => [
					...messages,
					partsPayload
						? { role: 'user' as const, content: text, parts: partsPayload }
						: { role: 'user' as const, content: text },
				]);
				// info 乐观追加即绑定线程：当前视图消息归属该线程，避免 messagesThreadId 长期为 null
				rt.setMessagesThreadId(targetThreadId);
				return;
			}
			// info not-running（轮次恰好结束的竞态）：落回下方常规发送路径
		}

		rt.clearPlanQuestion();
		rt.clearRootUserInputRequest(targetThreadId);

		if (opts?.threadId && opts.threadId !== rt.currentId) {
			await rt.shell.invoke('threads:select', opts.threadId);
			rt.setCurrentId(opts.threadId);
			await rt.loadMessages(opts.threadId);
		}

		rt.clearAgentReviewForThread(targetThreadId);
		if (effectiveMode === 'team') {
			rt.startTeamSession(targetThreadId, text);
		}
		const optimisticUserMessage = partsPayload
			? { role: 'user' as const, content: text, parts: partsPayload }
			: { role: 'user' as const, content: text };

		if (rt.resendFromUserIndex !== null) {
			const resendIdx = rt.resendFromUserIndex;
			rt.setInlineResendSegments([]);
			// info 防御：展示列表与宿主列表下标可能错位，夹取后避免负 slice 把历史清空
			rt.setMessages((messages) => {
				// 当前宿主持有消息列表
				const list = Array.isArray(messages) ? messages : [];
				// 安全起点（0..list.length）
				const start = clampResendIndex(resendIdx, list.length);
				return [...list.slice(0, start), optimisticUserMessage];
			});
		} else {
			rt.setComposerSegments([]);
			rt.setMessages((messages) => [...messages, optimisticUserMessage]);
		}
		// info 乐观追加即绑定线程：currentId 与 messagesThreadId 必须一致，否则加载/Plan 对账 effect 永久激活
		rt.setMessagesThreadId(targetThreadId);

		rt.setStreamingThinking('');
		rt.clearStreamingToolPreviewNow();
		rt.resetLiveAgentBlocks();
		const streamNonce = rt.beginStream(targetThreadId);

		if (opts?.planExecute && opts.planBuildPathKey) {
			const pathKey = opts.planBuildPathKey.trim().toLowerCase();
			if (pathKey) {
				rt.planBuildPendingMarkerRef.current = { threadId: targetThreadId, pathKey };
			}
		}

		if (rt.resendFromUserIndex !== null) {
			const resendIdx = rt.resendFromUserIndex;
			// info 稳定锚点：优先按落库消息 id 定位，避免停止/压缩后索引漂移
			const resendMsgId = rt.resendMessageId;
			// info 编辑重发按「消息列表归属线程」定位（currentId 与 messagesThreadId 可能错位，如停止新会话后立即切历史编辑）
			const editThreadId = rt.messagesThreadIdRef?.current ?? targetThreadId;
			rt.setResendFromUserIndex(null);
			rt.setResendMessageId(null);
			try {
				const result = (await rt.shell.invoke('chat:editResend', {
					threadId: editThreadId,
					visibleIndex: resendIdx,
					messageId: resendMsgId ?? undefined,
					...(dshSubmission ? { dshRequestId: dshSubmission.requestId } : {}),
					text,
					parts: partsPayload,
					mode: effectiveMode,
					modelId: effectiveModelId,
					knowledgeBaseIds, knowledgeItemIds,
					...webSearchOption,
					streamNonce,
				})) as { ok?: boolean; error?: string; code?: string; message?: string };

				if (!result?.ok) {
					failDshSubmission(typeof result?.error === 'string' ? result.error : 'chat-edit-resend-failed');
					rt.clearInFlightIpcRouting(targetThreadId);
					rt.resetStreamingSession({ clearThread: false });
					rt.streamStartedAtRef.current = null;
					rt.setResendFromUserIndex(resendIdx);
					rt.setResendMessageId(resendMsgId);
					// info 编辑重发失败回填：结构化 parts 优先（粘贴附件全文不在 wire 文本里），无 parts 回退 wire 解析
					rt.setInlineResendSegments(
						partsPayload && partsPayload.length > 0 ? partsToSegments(partsPayload) : userMessageToSegments(text)
					);
					if (result?.error !== 'aborted') {
						rt.flashComposerAttachErr(chatSendErrorMessage(result, rt.t));
					}
					void rt.loadMessages(editThreadId).catch(() => undefined);
				} else {
					acceptDshSubmission();
					void rt.refreshThreads();
				}
			} catch (e) {
				failDshSubmission(e instanceof Error ? e.message : String(e));
				rt.clearInFlightIpcRouting(targetThreadId);
				rt.resetStreamingSession({ clearThread: false });
				rt.streamStartedAtRef.current = null;
				rt.setResendFromUserIndex(resendIdx);
				rt.setResendMessageId(resendMsgId);
				// info 编辑重发失败回填：结构化 parts 优先（粘贴附件全文不在 wire 文本里），无 parts 回退 wire 解析
				rt.setInlineResendSegments(
					partsPayload && partsPayload.length > 0 ? partsToSegments(partsPayload) : userMessageToSegments(text)
				);
				const msg = e instanceof Error ? e.message : String(e);
				if (!/abort/i.test(msg)) {
					rt.flashComposerAttachErr(msg);
				}
				void rt.loadMessages(editThreadId).catch(() => undefined);
			}
			return;
		}

		try {
			const sendResult = (await rt.shell.invoke('chat:send', {
				threadId: targetThreadId,
				...(dshSubmission ? { dshRequestId: dshSubmission.requestId } : {}),
				text,
				parts: partsPayload,
				mode: effectiveMode,
				modelId: effectiveModelId,
				planExecute: opts?.planExecute,
				knowledgeBaseIds, knowledgeItemIds,
				...webSearchOption,
				streamNonce,
			})) as { ok?: boolean; error?: string; code?: string; message?: string };

			if (!sendResult?.ok) {
				rt.clearInFlightIpcRouting(targetThreadId);
				rt.resetStreamingSession({ clearThread: false });
				rt.streamStartedAtRef.current = null;
				rt.clearStreamingToolPreviewNow();
				rt.resetLiveAgentBlocks();
				if (sendResult?.error === 'aborted') {
					failDshSubmission('aborted');
					void rt.loadMessages(targetThreadId);
					return;
				}
				// info 竞态兜底：chat:send 报会话占用（本窗口 in-flight 判定漏判）时改走入队而非报错
				if (sendResult?.error === 'chat-in-flight' || sendResult?.code === 'chat-in-flight') {
					const enqueuedQueue = await enqueueChatQueueItemWithReceipt(rt.shell, {
						threadId: targetThreadId,
						...(dshSubmission ? { dshRequestId: dshSubmission.requestId } : {}),
						text,
						parts: partsPayload,
						mode: effectiveMode,
						modelId: effectiveModelId,
						planExecute: opts?.planExecute,
						knowledgeBaseIds, knowledgeItemIds,
						...webSearchOption,
					});
					if (enqueuedQueue) {
						acceptDshSubmission(enqueuedQueue.itemId);
						void rt.loadMessages(targetThreadId);
						return;
					}
				}
				// info 发送前置失败（用户消息未落库）：保留乐观用户消息并追加失败气泡，
				// info 会话内可读、失败气泡可一键重试（投影刷新会把未落库输入一并抹除，故不整轮刷新）
				failDshSubmission(typeof sendResult?.error === 'string' ? sendResult.error : 'chat-send-failed');
				const failedText = chatSendErrorMessage(sendResult, rt.t);
				rt.setMessages((prev) => [
					...prev,
					{
						role: 'assistant',
						content: failedText,
						status: 'failed',
						error: { detail: failedText, retryable: true },
					},
				]);
				rt.setMessagesThreadId(targetThreadId);
				return;
			}
			acceptDshSubmission();
			void rt.refreshThreads();
			const session = (await rt.shell.invoke('agent:getSession', targetThreadId)) as
				| { ok: true; session?: AgentSessionSnapshot | null }
				| { ok: false };
			if (session.ok) {
				rt.restoreAgentSession(targetThreadId, session.session ?? null);
			}
		} catch (e) {
			failDshSubmission(e instanceof Error ? e.message : String(e));
			rt.clearInFlightIpcRouting(targetThreadId);
			rt.resetStreamingSession({ clearThread: false });
			rt.streamStartedAtRef.current = null;
			rt.clearStreamingToolPreviewNow();
			rt.resetLiveAgentBlocks();
			const msg = e instanceof Error ? e.message : String(e);
			if (!/abort/i.test(msg)) {
				// info 异常失败与 chat:send 失败同口径：保留未落库输入并落失败气泡
				rt.setMessages((prev) => [
					...prev,
					{
						role: 'assistant',
						content: msg,
						status: 'failed',
						error: { detail: msg, retryable: true },
					},
				]);
				rt.setMessagesThreadId(targetThreadId);
			} else {
				void rt.loadMessages(targetThreadId);
			}
		}
	}, [deleteAcpSession]);

	const abortActiveStream = useCallback(async () => {
		const rt = runtimeRef.current;
		if (!rt.shell) {
			return;
		}
		// info 中止目标解析：优先「正在流式的线程」，其次当前查看线程，最后回落到本窗口在途路由表。
		// info 此前只取 currentId：等待态（awaitingReply 是窗口级单布尔）与查看线程不一致时，
		// info 中止会打到没有运行轮的线程 → 主进程无事可做，点击表现为「点了没反应/停不下来」。
		// info 兜底只在「既无流式线程、又无查看线程」时按路由表取唯一在途线程，避免误伤他窗口会话。
		const inFlightThreads = Array.from(rt.ipcInFlightChatThreadIdRef.current);
		const threadToAbort =
			rt.streamingThreadId ??
			rt.currentId ??
			(inFlightThreads.length === 1 ? inFlightThreads[0]! : null);
		if (!threadToAbort) {
			// info 无目标可中止：显式反馈，不再静默 return（静默会让用户以为按钮坏了）
			rt.flashComposerAttachErr(rt.t('app.stopAbortNoTarget'));
			return;
		}
		// info ACP 会话分流（T28）：绑定线程走 CODECLI_ACP_STOP（主进程 cancel→3s 升级 kill + 权限 cancelAll
		// info 由 service.stopTurn 路径联动），不触发 openclaw chat:abort 与其流式状态回收
		if (rt.codeCliAcpBindingsRef?.current[threadToAbort]) {
			setAcpTurnActive(threadToAbort, false);
			// info 窗口级等待态同步收敛（与乐观置位配套：停止后发送键恢复，不滞留「停止生成」）
			rt.setAwaitingReply(false);
			rt.setStreamingThreadId(null);
			try {
				await withInvokeTimeout(
					axiosInstance.post(NodeIPCServerUrl.CodeCliAcpStop, { threadId: threadToAbort }),
					ABORT_RPC_TIMEOUT_MS
				);
			} catch {
				rt.flashComposerAttachErr(rt.t('app.stopAbortFailed'));
			}
			return;
		}
		rt.planBuildPendingMarkerRef.current = null;
		rt.clearMistakeLimitRequest();
		// info 本地状态先收敛（不等 RPC 回包）：点击停止后 loading/流式缓冲/工具预览立即消失，
		// info 避免主进程繁忙或通道挂起时按钮永久停在「停止中」且页面看似无响应
		rt.clearStreamingToolPreviewNow();
		rt.resetLiveAgentBlocks();
		rt.clearRootUserInputRequest(threadToAbort);
		// info 中止即回收该线程的「等后台任务」标记：主进程 abortIdeChat 会联动取消后台任务，
		// info 渲染层据本次中止立即收敛，不再让壳头停在等待态
		rt.markAwaitingAsyncWork(threadToAbort, false);
		rt.setAwaitingReply(false);
		rt.setStreamingThreadId(null);
		// info 中止即清除该线程自动重试进行态（退避等待被中止时状态行立即消失，不等 done 回包）
		clearAutoRetryStatus(threadToAbort);
		// info 终态兜底：后端正常会推 done/error 收尾；若超时仍未收到（主进程悬挂/通道丢事件），
		// info 强制摘除该线程路由并回读权威消息，防止线程永久 in-flight 卡死输入
		const expectedNonce = rt.ipcStreamNonceRef.current.get(threadToAbort);
		const existingTimer = abortFallbackTimersRef.current.get(threadToAbort);
		if (existingTimer !== undefined) {
			window.clearTimeout(existingTimer);
		}
		const timer = window.setTimeout(() => {
			abortFallbackTimersRef.current.delete(threadToAbort);
			if (!rt.ipcInFlightChatThreadIdRef.current.has(threadToAbort)) {
				return;
			}
			if (
				expectedNonce !== undefined &&
				rt.ipcStreamNonceRef.current.get(threadToAbort) !== expectedNonce
			) {
				// info 中止后已开启新轮：兜底不得误伤新轮
				return;
			}
			const latest = runtimeRef.current;
			const isViewingAborted =
				latest.currentId === threadToAbort || latest.streamingThreadId === threadToAbort;
			rt.clearInFlightIpcRouting(threadToAbort);
			if (isViewingAborted) {
				latest.clearStreamingToolPreviewNow();
				latest.resetLiveAgentBlocks();
				latest.resetStreamingSession({ clearThread: false });
			}
			latest.markAwaitingAsyncWork(threadToAbort, false);
			clearAutoRetryStatus(threadToAbort);
			void latest.loadMessages(threadToAbort);
			void latest.refreshThreads();
		}, ABORT_TERMINAL_FALLBACK_MS);
		abortFallbackTimersRef.current.set(threadToAbort, timer);
		// info 中止 IPC 失败（通道异常 / 主进程拒绝 / 超时）不得中断后续收敛，也不得静默：
		// info 否则用户点了「停止生成」既看不到状态变化、也拿不到任何提示；失败时重发一次并回读消息补偿
		try {
			await withInvokeTimeout(
				rt.shell.invoke('chat:abort', threadToAbort),
				ABORT_RPC_TIMEOUT_MS
			);
		} catch {
			rt.flashComposerAttachErr(rt.t('app.stopAbortFailed'));
			void withInvokeTimeout(
				rt.shell.invoke('chat:abort', threadToAbort),
				ABORT_RPC_TIMEOUT_MS
			).catch(() => {
				/* 重发失败由兜底定时器收敛 */
			});
			void rt.loadMessages(threadToAbort);
		}
		// 与 App 原逻辑一致：不提前清 inFlight 路由，由后端 done/error 收尾正文流式状态；
		// done/error 处理器自身会清 ipcInFlightChatThreadIdRef；超过兜底时长仍未到达由定时器强收敛
	}, []);

	// info 用户「继续」：不追加用户消息，主进程按未回答 prompt 原样续跑或注入隐藏续跑指令
	const continueTurn = useCallback(async (opts?: { threadId?: string; dshSubmission?: { accepted(id?: string): void; failed(error?: string): void } }) => {
		const rt = runtimeRef.current;
		const targetThreadId = opts?.threadId ?? rt.currentId;
		const dshSubmission = opts?.dshSubmission;
		const failDshSubmission = (error?: string): void => {
			try { dshSubmission?.failed(error); }
			catch (caught) { console.error('[dsh-session] failed receipt callback failed', caught); }
		};
		if (!rt.shell || !targetThreadId) {
			failDshSubmission('thread-not-found');
			return;
		}
		// info 该线程仍在途：继续动作由渲染层禁用，此处兜底防重复派发
		if (rt.ipcInFlightChatThreadIdRef.current.has(targetThreadId)) {
			return;
		}
		const streamNonce = rt.beginStream(targetThreadId);
		try {
			const result = (await rt.shell.invoke('chat:continue', {
				threadId: targetThreadId,
				streamNonce,
			})) as { ok?: boolean; error?: string; code?: string; message?: string };
			if (!result?.ok) {
				rt.clearInFlightIpcRouting(targetThreadId);
				rt.resetStreamingSession({ clearThread: false });
				rt.flashComposerAttachErr(chatSendErrorMessage(result, rt.t));
				try { dshSubmission?.failed(result?.error ?? 'continue-failed'); }
				catch (error) { console.error('[dsh-session] failed receipt callback failed', error); }
				return;
			}
			try { dshSubmission?.accepted(); }
			catch (error) { console.error('[dsh-session] accepted receipt callback failed', error); }
			void rt.refreshThreads();
		} catch (e) {
			rt.clearInFlightIpcRouting(targetThreadId);
			rt.resetStreamingSession({ clearThread: false });
			const msg = e instanceof Error ? e.message : String(e);
			if (!/abort/i.test(msg)) {
				rt.flashComposerAttachErr(msg);
			}
		}
	}, []);

	return {
		sendMessage,
		abortActiveStream,
		continueTurn,
	};
}

export function useStreamingChatSubscription(runtime: StreamingSubscriptionRuntime) {
	const runtimeRef = useRef(runtime);
	runtimeRef.current = runtime;

	useEffect(() => {
		const shell = runtime.shell;
		if (!shell) {
			return;
		}
		/**
		 * 编码 CLI ACP 事件处理（T21/T22）：gen/seq 门控 + 折叠进外部 store（acpStreamStore）。
		 * gen 跟随：唤醒/恢复后代次递增，有序流内收到更大 gen 即跟随（旧代次不可能晚到）；
		 * 未绑定线程的 ACP 事件防御丢弃（正常流中绑定先于事件建立）。
		 * 折叠结果经 commitAcpStreamEntry 通知订阅组件（流式区/usage_bar），不经 App 顶层 state。
		 */
		const handleAcpEvent = (payload: AcpEventPayload): void => {
			const rt = runtimeRef.current;
			const binding = rt.codeCliAcpBindingsRef?.current[payload.threadId];
			if (!binding) {
				return;
			}
			// info 回合终结动作（先于入库折叠）：收敛回合标记与窗口等待态，正文已落库 → loadMessages 恢复历史
			if (payload.lifecycle?.kind === 'turn_finished') {
				setAcpTurnActive(payload.threadId, false);
				if (payload.threadId === rt.currentIdRef.current) {
					rt.setAwaitingReply(false);
					rt.setStreamingThreadId(null);
					void rt.loadMessages(payload.threadId);
				}
			}
			// info /session delete：清空本地流式草稿并从主进程重读（线程已重置为懒后继）
			if (payload.lifecycle?.kind === 'session_deleted') {
				setAcpTurnActive(payload.threadId, false);
				clearAcpStreamEntry(payload.threadId);
				if (payload.threadId === rt.currentIdRef.current) {
					rt.setAwaitingReply(false);
					rt.setStreamingThreadId(null);
					void rt.loadMessages(payload.threadId);
				}
				return;
			}
			const entry = getOrCreateAcpStreamEntry(payload.threadId, binding.gen);
			if (payload.gen > entry.boundGen) {
				entry.boundGen = payload.gen;
			}
			const applied = applyAcpEvent(entry.draft, payload, {
				bindingGen: entry.boundGen,
				lastSeq: entry.lastSeq,
			});
			if (!applied) {
				return;
			}
			commitAcpStreamEntry(payload.threadId, applied);
		};

		// info T24 防御：15s 无活动 tick——仅做「状态对账 + 恢复等待态」，不再凭本地超时假收敛。
		// info 根因：服务端 turnActive 未复位时，旧逻辑在 catch/超时分支清本地标记却不中止主进程，
		// info 导致 UI 看似已结束、主进程仍卡死；现由主进程回合看门狗自动中止，本 tick 只读取权威快照。
		const acpDefenseTimer = window.setInterval(() => {
			const rt = runtimeRef.current;
			const now = Date.now();
			const bindings = rt.codeCliAcpBindingsRef?.current ?? {};
			for (const threadId of Object.keys(bindings)) {
				const entry = readAcpStreamEntry(threadId);
				if (!entry || !entry.turnActive) {
					continue;
				}
				if (now - entry.lastEventAt < ACP_TURN_IDLE_TIMEOUT_MS) {
					continue;
				}
				if (entry.draft.pendingPermissions.length > 0) {
					// info 权限等待暂停计时（等应答事件刷新活性）
					continue;
				}
				// info 对账限流：挂死时 2s tick 不得演化为 2s 轮询
				if (now - entry.lastReconcileAt < ACP_STATE_RECONCILE_MIN_MS) {
					continue;
				}
				entry.lastReconcileAt = now;
				void axiosInstance
					.post(NodeIPCServerUrl.CodeCliAcpState, { threadId })
					.then((res) => {
						const snap = (res.data as { snapshot?: { gen: number; turnActive: boolean; lastEventAt: number; turnStartedAt?: number; turnIdleTimeoutMs?: number; queue: { id: string; text: string }[]; pendingPermissions: unknown[]; state: string } | null }).snapshot;
						if (!snap) {
							setAcpTurnActive(threadId, false);
							return;
						}
						restoreAcpStreamSnapshot(threadId, snap);
						if (!snap.turnActive) {
							setAcpTurnActive(threadId, false);
							return;
						}
						// info 服务端仍在执行：恢复等待态与停止键（重载/切线程后仍可中止）
						const current = runtimeRef.current;
						if (threadId === current.currentIdRef.current) {
							current.setAwaitingReply(true);
							current.setStreamingThreadId(threadId);
						}
					})
					.catch(() => {
						// info 查询失败保持现状（不虚假收敛），由主进程看门狗/用户停止兜底
					});
			}
			void rt;
		}, ACP_DEFENSE_TICK_MS);
		// info 高频事件线程刷新节流（500ms 合并）：标题更新/后台任务事件风暴下
		// info 每次 refreshThreads 都走全量 IPC + setState，合并为窗口期内一次
		let refreshThreadsTimer: ReturnType<typeof setTimeout> | null = null;
		const refreshThreadsThrottled = (): void => {
			if (refreshThreadsTimer !== null) {
				return;
			}
			refreshThreadsTimer = setTimeout(() => {
				refreshThreadsTimer = null;
				void runtimeRef.current.refreshThreads();
			}, 500);
		};
		const unsub = shell.subscribeChat((raw: unknown) => {
			const rt = runtimeRef.current;
			const payload = raw as ChatStreamPayload;
			// info 编码 CLI ACP 事件分流（T21）：独立 gen/seq 门控，不经 openclaw inFlight/nonce 链路
			if ((payload as { source?: string }).source === 'codecli-acp') {
				handleAcpEvent(payload as unknown as AcpEventPayload);
				return;
			}
			// info 请求诊断收尾：done/error 终态即标记结束（结束的追踪供连接线收起后保留静默提示）
			if (payload.type === 'done' || payload.type === 'error') {
				endRequestTrace(payload.threadId, Date.now());
			}
			if (payload.type === 'thread_title_updated') {
				refreshThreadsThrottled();
				return;
			}
			if (payload.type === 'threads_focus_changed') {
				// info 本窗口焦点登记变更（外部直连 select 的定向推送）：同步改写焦点并触发
				// 待决交互恢复；同值时宿主侧 React bail out 无副作用，与 UI 选择路径幂等收敛
				rt.applyExternalFocus(payload.threadId);
				return;
			}
			if (payload.type === 'context_overflow_recovered') {
				// info 溢出自动恢复：强制压缩已落库 → 刷新侧栏 + 当前线程重载消息（历史被压缩重写）；
				// info 恢复中的轮次会继续推后续流式事件（重跑同参轮次），无需额外路由处理
				if (payload.threadId === rt.currentIdRef.current) {
					void rt.loadMessages(payload.threadId);
				}
				refreshThreadsThrottled();
				return;
			}
			if (payload.type === 'context_usage') {
				// info 权威用量登记：主进程压缩判定处下发，计量条据此渲染（本地估算仅作未下发时的回退）
				rt.setThreadContextUsage((prev) => ({
					...prev,
					[payload.threadId]: {
						threadId: payload.threadId,
						modelId: payload.modelId,
						usedTokens: payload.usedTokens,
						preCompactTokens: payload.preCompactTokens,
						thresholdTokens: payload.thresholdTokens,
						windowTokens: payload.windowTokens,
						level: payload.level,
						nonMessagePrefixTokens: payload.nonMessagePrefixTokens ?? 0,
					},
				}));
				return;
			}
			if (payload.type === 'async_job_update') {
				// info 后台任务事件（旁路 inFlight/nonce 门控）：
				// job_settled=任务结算 → toast 提示（可点击跳转线程）；
				// jobs_changed=状态迁移合帧 → 仅刷新侧栏/任务面板（不代表要开新轮）；
				// async_result/steer=结果投递或续跑轮派发 → 重挂 in-flight 路由，
				// 让主进程 dispatchTurn 推出的无 streamNonce 轮级事件通过门控进入正常流式渲染
				if (payload.kind === 'jobs_changed') {
					// info 状态迁移帧在任务结束/中止时也会到达：若按「即将开轮」处理会把已收尾的线程
					// info 置回生成态（停止键常驻、收发失能）并永久留在 in-flight 路由表
					refreshThreadsThrottled();
					return;
				}
				if (payload.kind === 'job_settled') {
					// info 三态结算：completed=成功 / failed=失败 / cancelled=被中止或对话重写作废
					// info cancelled 不是失败（重写会作废在跑的后台任务），用非错误样式 + 独立文案
					const cancelled = payload.status === 'cancelled';
					const ok = payload.status !== 'failed';
					const label = payload.label || payload.jobId || '';
					rt.showTransientToast(
						ok,
						cancelled
							? rt.t('agent.asyncJob.settleCancelled', { label })
							: ok
								? rt.t('agent.asyncJob.settled', { label })
								: rt.t('agent.asyncJob.settleFailed', { label }),
						undefined,
						{ threadId: payload.threadId, jobId: payload.jobId }
					);
				} else {
					// info 重挂该线程的 in-flight 路由（多线程并行：按线程精确登记）
					// info 后续轮即将开跑：摘掉「等后台任务」标记，该线程回到生成语义
					rt.markAwaitingAsyncWork(payload.threadId, false);
					rt.ipcInFlightChatThreadIdRef.current.add(payload.threadId);
					if (payload.threadId === rt.currentIdRef.current) {
						rt.setAwaitingReply(true);
						rt.setStreamingThreadId(payload.threadId);
						// info 消息对账：投递/steer 消息已由主进程先行落库（乐观消息替换为持久化版本）
						void rt.loadMessages(payload.threadId);
					}
				}
				refreshThreadsThrottled();
				return;
			}
			if (payload.type === 'loop_round_dispatched') {
				// info 循环轮：主进程绕过渲染层发送路径直接开轮，需重挂该线程 in-flight 路由，
				// info 否则本轮 delta/done 被下方门控丢弃（失去流式视图与停止键）；循环体已落库，回读补齐
				rt.ipcInFlightChatThreadIdRef.current.add(payload.threadId);
				if (payload.threadId === rt.currentIdRef.current) {
					rt.setAwaitingReply(true);
					rt.setStreamingThreadId(payload.threadId);
					void rt.loadMessages(payload.threadId);
				}
				refreshThreadsThrottled();
				return;
			}
			if (payload.type === 'queue_dispatched') {
				// info 队列自动派发轮：主进程绕过渲染层发送路径直接开轮，需重挂该线程 in-flight 路由，
				// 否则后续流式事件被下方门控丢弃（与 async_result/steer 相同重挂逻辑）
				// info 队首已开跑：摘掉「等后台任务」标记，避免壳头仍停在「后台任务运行中」
				rt.markAwaitingAsyncWork(payload.threadId, false);
				rt.ipcInFlightChatThreadIdRef.current.add(payload.threadId);
				if (payload.threadId === rt.currentIdRef.current) {
					rt.setAwaitingReply(true);
					rt.setStreamingThreadId(payload.threadId);
					// info 队列项已由主进程落库，重载消息让该条用户消息与后续回复正常呈现
					void rt.loadMessages(payload.threadId);
				}
				refreshThreadsThrottled();
				return;
			}
			if (payload.type === 'agent_session_sync') {
				rt.restoreAgentSession(payload.threadId, payload.session);
				if (payload.threadId === rt.currentIdRef.current) {
					void rt.refreshThreads();
				}
				return;
			}
			if (payload.type === 'team_session_sync') {
				// info 团队快照漂移同步：仅挂起提案 id 与本地不一致时重建（防恢复后陈旧审批卡）
				rt.syncTeamSessionIfDrifted(
					payload.threadId,
					payload.teamSession as import('../hooks/teamSessionTypes').TeamSessionSnapshot
				);
				return;
			}
			if (payload.type === 'sub_agent_background_done') {
				// info 后台子 agent 完成：刷新线程 + 弹出可点击跳转 toast（threadId/agentId 齐备激活点击分支）
				refreshThreadsThrottled();
				const label =
					payload.success
						? rt.t('agent.backgroundTaskDone', { taskId: payload.agentId })
						: rt.t('agent.backgroundTaskFailed', { taskId: payload.agentId });
				rt.showTransientToast(payload.success, label, undefined, {
					threadId: payload.threadId,
					agentId: payload.agentId,
				});
				// info 子任务终态审批卡对账：当前卡为同一子任务的审批（agentId 匹配）时移除，防任务结束后失效卡残留；
				// info 主轮审批（无 agentId）不受影响（清卡由主轮 done/error + 终态对账驱动，无审批超时）
				rt.setToolApprovalRequest((prev) =>
					prev && prev.agentId && prev.agentId === payload.agentId ? null : prev,
				);
				return;
			}
			if (payload.type === 'knowledge_writeback_update') {
				// info 知识回写任务/候选状态变化：广播到页面事件，消息下方状态行按需刷新（不拉取知识正文）
				if (typeof window !== 'undefined') {
					window.dispatchEvent(
						new CustomEvent('yuna:knowledge-writeback-update', { detail: payload })
					);
				}
				return;
			}
			if (payload.type === 'agent_pause_state') {
				// info 进程级暂停状态提示（无 threadId：暂停作用于全部会话）
				const text =
					payload.ok === false
						? `暂停操作失败：${payload.error ?? '未知原因'}`
						: payload.paused
							? `已暂停${payload.activeHolds ? `（驻留 ${payload.activeHolds} 个任务）` : ''}`
							: '已恢复';
				rt.showTransientToast(payload.ok !== false, text);
				return;
			}
			if (payload.type === 'loop_state') {
				// info 循环运行态推送（AK5）：写入外部 store 驱动 composer 状态行；
				// info status 缺省（停轮/结束）即清除，状态行零痕迹
				if (payload.status === undefined) {
					clearLoopRunState(payload.threadId);
				} else {
					setLoopRunState(payload.threadId, {
						status: payload.status,
						round: payload.round ?? 0,
						maxRounds: payload.maxRounds ?? 0,
					});
				}
				return;
			}
			if (payload.type === 'auto_retry') {
				// info 自动重试进行态推送：retrying=退避等待中写入 store 驱动状态行；
				// info cleared=退避结束/开跑即清除，同一线程始终只保留一条状态
				if (payload.status === 'cleared') {
					clearAutoRetryStatus(payload.threadId);
				} else {
					setAutoRetryStatus(payload.threadId, {
						attempt: payload.attempt ?? 0,
						maxAttempts: payload.maxAttempts ?? 0,
						reason: payload.reason ?? 'transient',
						...(payload.deadlineEpochMs !== undefined
							? { deadlineEpochMs: payload.deadlineEpochMs }
							: {}),
					});
				}
				return;
			}
			if (payload.type === 'request_trace') {
				// info 请求实时诊断：写入连接线数据源（新请求以更大 id 覆盖旧追踪）
				setRequestTrace(payload.threadId, payload.trace);
				return;
			}
			if (payload.type === 'cleanse_started') {
				// info 清理修复启动：初始化线程运行态（状态卡数据源）
				setCleanseRunState(payload.threadId, createCleanseSnapshot(payload.runId));
				return;
			}
			if (payload.type === 'cleanse_progress') {
				// info 清理进度：轮次/批次/已修复/未修复按事件归约，状态卡实时刷新
				const snapshot = readCleanseRunState(payload.threadId) ?? createCleanseSnapshot(payload.runId);
				setCleanseRunState(payload.threadId, reduceCleanseProgress(snapshot, payload.event));
				return;
			}
			if (payload.type === 'cleanse_report') {
				// info 清理完成：收敛为完成卡（已修复/未修复/跳过/失败上下文）
				const snapshot = readCleanseRunState(payload.threadId) ?? createCleanseSnapshot(payload.runId);
				setCleanseRunState(payload.threadId, completeCleanseSnapshot(snapshot, payload.report, payload.skipped));
				return;
			}
			if (payload.type === 'cleanse_failed') {
				// info 清理失败：保留失败原因，完成卡切换失败态
				const snapshot = readCleanseRunState(payload.threadId) ?? createCleanseSnapshot(payload.runId);
				setCleanseRunState(payload.threadId, failCleanseSnapshot(snapshot, payload.error));
				return;
			}
			if (payload.type === 'cleanse_conflict') {
				// info 文件所有权冲突由主进程按转交/重派处理，渲染层无需额外状态
				return;
			}
			if (payload.type === 'ide_dap_state') {
				// info 调试会话状态事件：写入 debugStateStore，Dock 面板订阅消费
				applyIdeDapStateEvent(payload);
				return;
			}
			if (payload.type === 'ide_debug_result') {
				// info 调试结果事件：收敛到 store，供 Dock「最近一次调试结果」区展示
				applyDebugResultEvent(payload);
				return;
			}
			if (payload.type === 'agent_ui_hint') {
				// info 通用轻提示（侧路问答 / 自动重置建议）：仅当前线程展示，不写入会话历史
				if (payload.threadId !== rt.currentIdRef.current) {
					return;
				}
				rt.showTransientToast(payload.ok !== false, String(payload.message ?? ''));
				return;
			}
			if (payload.type === 'voice_fallback_notice') {
				// info 在线/本地 TTS 引擎回退系统语音提示：进程级事件，全窗口可见（与线程无关）
				rt.showTransientToast(
					false,
					rt.t('agent.voiceFallbackNotice', { engine: payload.engine, reason: payload.reason }),
					6000,
				);
				return;
			}
			if (payload.type === 'advisor_note') {
				// info advisor 旁路审阅旁注：仅当前查看线程提示；含 blocker 以警示色（ok=false）
				if (payload.threadId !== rt.currentIdRef.current) {
					return;
				}
				if (payload.notes.length > 0) {
					const hasBlocker = payload.notes.some((note) => note.severity === 'blocker');
					const summary = payload.notes.map((note) => `${note.severity}: ${note.text}`).join(' · ');
					rt.showTransientToast(
						!hasBlocker,
						`${rt.t('agent.advisorNote', { count: payload.notes.length })} — ${summary}`,
					);
					// info 审查建议已作为旁注消息落库：重拉消息，渲染为审查卡片
					void rt.loadMessages(payload.threadId);
				}
				return;
			}
			if (payload.type === 'irc_relay') {
				// info IRC agent↔agent 中转：展示用提示（不落消息、不区分线程）
				rt.showTransientToast(true, `[IRC ${payload.from} → ${payload.to}] ${payload.body}`);
				return;
			}
			if (payload.type === 'continuation_scheduled') {
				// info 通用续跑轮：主进程 800ms 后派发新轮（无用户气泡）。先重挂该线程 in-flight 路由，
				// info 否则该轮 delta/done 会被 inFlight 门控丢弃；窗口级等待/流式态仅当前线程改（与 async_job_update 相同门控）
				rt.ipcInFlightChatThreadIdRef.current.add(payload.threadId);
				if (payload.threadId === rt.currentIdRef.current) {
					rt.setStreamingThreadId(payload.threadId);
					rt.setAwaitingReply(true);
				}
				rt.setContinuationNoticeByThread?.((prev) => {
					const existing = prev[payload.threadId];
					if (
						existing &&
						existing.round === payload.round &&
						existing.maxRounds === payload.maxRounds &&
						existing.reason === payload.reason
					) {
						return prev;
					}
					return {
						...prev,
						[payload.threadId]: {
							round: payload.round,
							maxRounds: payload.maxRounds,
							reason: payload.reason,
						},
					};
				});
				return;
			}
			if (payload.type === 'model_fallback') {
				// info 模型回退链：主进程切换模型重跑当前轮（无用户气泡）。重挂该线程 in-flight 路由，
				// info 否则该轮 delta/done 会被 inFlight 门控丢弃；当前线程弹「已切换回退模型」提示
				rt.ipcInFlightChatThreadIdRef.current.add(payload.threadId);
				if (payload.threadId === rt.currentIdRef.current) {
					rt.setStreamingThreadId(payload.threadId);
					rt.setAwaitingReply(true);
					rt.showTransientToast(
						true,
						rt.t('agent.modelFallback', { attempt: String(payload.attempt) })
					);
				}
				return;
			}
			if (payload.type === 'vision_fallback') {
				// info 视觉兜底：含图轮临时切换多模态兜底模型（下轮自动回归主模型）。当前线程弹「已由 XX 代读」标注，
				// info 不改 in-flight 路由（事件在轮次开始前发射，主轮 delta/done 走既有路由）
				if (payload.threadId === rt.currentIdRef.current) {
					rt.showTransientToast(
						true,
						rt.t('agent.visionFallback', { model: payload.modelName })
					);
				}
				return;
			}
			if (payload.type === 'tool_approval_request') {
				// info 审批前置区处理（旁路 inFlight 门控）：主轮审批天然处于 inFlight 期间行为不变；
				// info 嵌套子任务审批（payload.agentId 存在）在主轮 done 后跨轮可达，不被门控丢弃
				if (payload.threadId === rt.currentIdRef.current) {
					rt.setToolApprovalRequest({
						approvalId: payload.approvalId,
						toolName: payload.toolName,
						command: payload.command,
						path: payload.path,
						detail: payload.detail,
						...(payload.agentId ? { agentId: payload.agentId } : {}),
					});
				}
				return;
			}
			if (payload.type === 'tool_approval_dismissed') {
				// info 主进程审批门已落定/取消（含超时与其他窗口响应）：按 id 撤卡，旁路 inFlight 门控
				rt.setToolApprovalRequest((prev) =>
					prev && prev.approvalId === payload.approvalId ? null : prev,
				);
				return;
			}
			if (payload.type === 'user_input_dismissed') {
				// info 主进程提问门已落定/取消（含超时与其他窗口响应）：按请求 id 撤卡，旁路 inFlight 门控
				if (rt.dismissRootUserInputRequest) {
					rt.dismissRootUserInputRequest(payload.threadId, payload.requestId);
				} else if (payload.threadId === rt.currentIdRef.current) {
					rt.setRootUserInputRequest(payload.threadId, null);
				}
				return;
			}
			if (payload.type === 'cfg_approval_request') {
				// info cfg 设置写审批（三态卡）：仅当前线程展示；审批门在轮内挂起，故与工具审批相同旁路
				if (payload.threadId === rt.currentIdRef.current) {
					rt.setCfgApprovalRequest({
						approvalId: payload.approvalId,
						path: payload.path,
						previous: payload.previous,
						value: payload.value,
						save: payload.save,
						...(payload.shadowedBy ? { shadowedBy: payload.shadowedBy } : {}),
					});
				}
				return;
			}
			if (payload.type === 'user_input_request') {
				// info 子任务提问旁路 inFlight 门控：主轮 done 后子 agent 的提问跨轮可达，不被门控丢弃（与审批卡相同旁路）；
				// info 主轮提问（agentId=ide-agent）与团队提问（teamRoleScope）维持门内原路径，行为不变
				const isTeamScopedQuestion =
					'teamRoleScope' in payload && !!payload.teamRoleScope;
				const isSubAgentQuestion =
					!isTeamScopedQuestion &&
					payload.request.agentId !== 'ide-agent' &&
					payload.request.agentId.length > 0;
				if (isSubAgentQuestion) {
					if (payload.threadId === rt.currentIdRef.current) {
						rt.setRootUserInputRequest(payload.threadId, payload.request);
					}
					return;
				}
			}
			if (payload.type === 'agent_mistake_limit') {
				// info 错误上限门旁路 inFlight 门控：主轮 done/error 清路由后或线程切换/刷新后
				// info 事件仍可能到达，门内处理会被丢弃且永不重试；仅当前线程展示（与审批卡相同旁路）
				if (payload.threadId === rt.currentIdRef.current) {
					rt.setMistakeLimitRequest({
						recoveryId: payload.recoveryId,
						consecutiveFailures: payload.consecutiveFailures,
						threshold: payload.threshold,
					});
				}
				return;
			}
			if (payload.type === 'agent_first_chunk_gate') {
				// info 首包预警门旁路 inFlight 门控（与错误上限门相同）：预警事件在流建立早期到达，
				// 路由表已有线程但门内 nonce 核对可能拦不住跨窗口场景；仅当前线程弹窗（防串线程）
				if (payload.threadId === rt.currentIdRef.current) {
					rt.setFirstChunkGateRequest({
						gateId: payload.gateId,
						warnMs: payload.warnMs,
						terminateMs: payload.terminateMs,
					});
				}
				return;
			}
			const inFlight = rt.ipcInFlightChatThreadIdRef.current;
			// info 外部直连（RPC/自动化）发起的团队轮不在渲染层 in-flight 路由表内，team_* 事件
			// info 会被下方门控整体丢弃（计划卡/任务卡/阶段永不呈现）；团队会话由主进程单例编排、
			// info 事件来源可信，按线程补登记路由与 nonce，让后续事件走常规门控与终态收尾。
			if (!inFlight.has(payload.threadId) && String(payload.type).startsWith('team_')) {
				inFlight.add(payload.threadId);
				if (payload.streamNonce !== undefined) {
					rt.ipcStreamNonceRef.current.set(payload.threadId, payload.streamNonce);
				}
				if (payload.threadId === rt.currentIdRef.current) {
					rt.setAwaitingReply(true);
					rt.setStreamingThreadId(payload.threadId);
				}
				// info 外部起轮无本地发送路径：补拉持久化消息，否则 hasConversation 恒 false，
				// info 团队时间线/计划卡不渲染（用户消息已由主进程落库，此处只做回读）
				void rt.loadMessages(payload.threadId);
				refreshThreadsThrottled();
			}
			if (!inFlight || !inFlight.has(payload.threadId)) {
				// info 外部直连（RPC/自动化/队列）发起的轮次不在渲染层 in-flight 路由表内，
				// info 终态事件会被门控整体丢弃，导致中止标记/失败气泡与重试入口不呈现。
				// info 无 streamNonce 的终态事件在此补登记，交给下方常规 done/error 收尾，
				// info 与本地发送路径共用同一落位/刷新语义。
				if ((payload.type === 'done' || payload.type === 'error') && payload.streamNonce === undefined) {
					inFlight?.add(payload.threadId);
				} else {
					// info 带 nonce 或非终态：无法安全接管，仅回读持久化消息并收敛等待位
					if (payload.type === 'done' || payload.type === 'error') {
						rt.setStreamingThreadId((prev) => (prev === null || prev === payload.threadId ? null : prev));
						rt.setAwaitingReply(false);
						if (payload.threadId === rt.currentIdRef.current) {
							void rt.loadMessages(payload.threadId);
						}
						void rt.refreshThreads();
					}
					return;
				}
			}
			// info nonce 按线程核对：无 nonce 的轮级事件（steer/续跑）直接放行
			const expectedNonce = rt.ipcStreamNonceRef.current.get(payload.threadId);
			if (
				payload.streamNonce !== undefined &&
				payload.streamNonce !== expectedNonce
			) {
				return;
			}

			const visible = payload.threadId === rt.currentIdRef.current;
			/* plan_question_request 可能带 teamRoleScope；须先弹出 UI，再写入对应专家工作流 */
			if (payload.type === 'plan_question_request') {
				if (visible) {
					rt.setPlanQuestion(payload.question);
					rt.setPlanQuestionRequestId(payload.requestId);
				}
				if ('teamRoleScope' in payload && payload.teamRoleScope) {
					rt.applyTeamPayload(payload);
				}
				return;
			}
			if (payload.type === 'user_input_request') {
				if ('teamRoleScope' in payload && payload.teamRoleScope) {
					rt.applyTeamPayload(payload);
				} else if (visible) {
					rt.setRootUserInputRequest(payload.threadId, payload.request);
				}
				return;
			}
			if (payload.type === 'team_error') {
				// info 团队致命失败（lead 规划/专家模型不可用）：toast 显式提示（原仅主进程日志，前端零感知）
				rt.showTransientToast(false, payload.message);
				return;
			}
			if (payload.type === 'team_phase') {
				// info 团队终态（delivering/cancelled）清 chat inFlight 路由：团队轮次不推 chat 级
				// done/error（收尾走 team_phase + team_lead_final），不清会让 ipcInFlight 残留至下次发送
				if (
					payload.phase === 'delivering' ||
					payload.phase === 'cancelled'
				) {
					// info 终态按线程精确摘除路由（多线程并行不影响其他线程）
					rt.ipcInFlightChatThreadIdRef.current.delete(payload.threadId);
					// info 终态补齐 done 分支等价清理：awaitingReply 残留会让 thinking tick
					// 每秒跳动，streamingThreadId 残留侧栏（团队轮次主 streaming 恒空但状态位已置）
					delete rt.offThreadStreamDraftsRef.current[payload.threadId];
					if (payload.threadId === rt.currentIdRef.current) {
						rt.resetStreamingSession({ clearThread: false });
						rt.setStreamingThinking('');
						rt.setToolApprovalRequest(null);
						rt.setCfgApprovalRequest(null);
						rt.setMistakeLimitRequest(null);
						rt.setFirstChunkGateRequest(null);
						rt.setPlanQuestionRequestId(null);
						rt.clearStreamingToolPreviewNow();
						rt.resetLiveAgentBlocks();
						rt.setFileChangesDismissed(false);
						rt.setDismissedFiles(new Set());
					}
					// info 终态刷新持久化消息与线程列表（与 done 分支相同语义）：主进程在推送本事件的
					// 同一同步块内紧邻执行 onFinish 落库（pushIdeChatEvent 为同步 send，渲染层处理事件
					// 时跨进程已到下一任务），此处 IPC 回读时快照必已更新；不刷新会让 messages 缺失
					// assistant 终答 → 上下文计量条停留在发送前估值
					void rt.loadMessages(payload.threadId);
					void rt.refreshThreads();
				}
			}
			if ('teamRoleScope' in payload && payload.teamRoleScope) {
				rt.applyTeamPayload(payload);
				return;
			}
			const ensureDraft = (): OffThreadStreamDraft => {
				const m = rt.offThreadStreamDraftsRef.current;
				const tid = payload.threadId;
				let row = m[tid];
				if (!row) {
					row = {
						streaming: '',
						streamingThinking: '',
						liveAssistantBlocks: createEmptyLiveAgentBlocks(),
					};
					m[tid] = row;
					return row;
				}
				const normalized = ensureDraftHasLiveBlocks(row);
				m[tid] = normalized;
				return normalized;
			};
			const patchStream = (updater: (s: string) => string) => {
				if (visible) {
					rt.setStreaming(updater);
				} else {
					const d = ensureDraft();
					d.streaming = updater(d.streaming);
				}
			};
			const patchThinking = (updater: (s: string) => string) => {
				if (visible) {
					rt.setStreamingThinking(updater);
				} else {
					const d = ensureDraft();
					d.streamingThinking = updater(d.streamingThinking);
				}
			};

			const upsertLiveBlocks = (
				fragment: Parameters<typeof applyLiveAgentChatPayload>[1]
			) => {
				const agentLike =
					rt.composerMode === 'agent' ||
					rt.composerMode === 'plan' ||
					rt.composerMode === 'team';
				if (!agentLike) {
					return;
				}
				if (visible) {
					rt.setLiveAssistantBlocks((st) => applyLiveAgentChatPayload(st, fragment));
				} else {
					const d = ensureDraft();
					d.liveAssistantBlocks = applyLiveAgentChatPayload(d.liveAssistantBlocks, fragment);
				}
			};
			const applyToolInputDeltaUi = (p: { name: string; partialJson: string; index: number }) => {
				if (visible) {
					if (rt.streamingToolPreviewClearTimerRef.current !== null) {
						window.clearTimeout(rt.streamingToolPreviewClearTimerRef.current);
						rt.streamingToolPreviewClearTimerRef.current = null;
					}
					rt.setStreamingToolPreview({
						name: p.name,
						partialJson: p.partialJson,
						index: p.index,
					});
				}
				upsertLiveBlocks({
					type: 'tool_input_delta',
					name: p.name,
					partialJson: p.partialJson,
					index: p.index,
				});
			};

			if (payload.type === 'delta') {
				const subParent = payload.parentToolCallId;
				if (subParent) {
					return;
				} else {
					if (visible && payload.text.length > 0) {
						rt.markFirstToken();
					}
					patchStream((s) => s + payload.text);
					upsertLiveBlocks({
						type: 'delta',
						text: payload.text,
					});
				}
			} else if (payload.type === 'tool_input_delta') {
				if (!payload.parentToolCallId) {
					applyToolInputDeltaUi({
						name: payload.name,
						partialJson: payload.partialJson,
						index: payload.index,
					});
				}
			} else if (payload.type === 'thinking_delta') {
				const parentToolCallId = payload.parentToolCallId;
				if (parentToolCallId) {
					return;
				} else {
					patchThinking((s) => s + payload.text);
					upsertLiveBlocks({
						type: 'thinking_delta',
						text: payload.text,
					});
				}
			} else if (payload.type === 'tool_call') {
				if (
					visible &&
					!payload.parentToolCallId &&
					payload.name === 'plan_submit_draft' &&
					rt.shell
				) {
					try {
						const parsedArgs = JSON.parse(payload.args) as Record<string, unknown>;
						const normalized = normalizePlanDraftSubmission(parsedArgs);
						if (normalized.ok) {
							const parsedPlan = planDraftToParsedPlan(normalized.draft);
							rt.setParsedPlan(parsedPlan);
							void (async () => {
								const filename = generatePlanFilename(parsedPlan.name);
								const result = (await rt.shell!.invoke('plan:save', {
									filename,
									content: toPlanMd(parsedPlan),
									workspaceRoot: rt.workspaceRoot ?? '',
								})) as
									| { ok: true; path: string; relPath?: string }
									| { ok: false };
								if (result.ok) {
									rt.setPlanFilePath(result.path);
									rt.setPlanFileRelPath(result.relPath ?? null);
								}
								await rt.shell!.invoke('plan:saveStructured', {
									threadId: payload.threadId,
									plan: planDraftToThreadPlan(normalized.draft, {
										path: result.ok ? result.path : null,
										relPath: result.ok ? result.relPath ?? null : null,
									}),
								});
							})();
						}
					} catch {
						// Ignore malformed draft args; the tool result path will surface the error.
					}
				}
				if (
					visible &&
					!payload.parentToolCallId &&
					rt.streamingToolPreviewClearTimerRef.current !== null
				) {
					window.clearTimeout(rt.streamingToolPreviewClearTimerRef.current);
					rt.streamingToolPreviewClearTimerRef.current = null;
				}
				if (payload.parentToolCallId) {
					return;
				}
				const marker = `\n<tool_call tool="${payload.name}">${payload.args}</tool_call>\n`;
				patchStream((s) => s + marker);
				upsertLiveBlocks({
					type: 'tool_call',
					name: payload.name,
					args: payload.args,
					toolCallId: payload.toolCallId,
				});
			} else if (payload.type === 'tool_result') {
				if (!payload.parentToolCallId && visible) {
					rt.setStreamingToolPreview(null);
				}
				if (payload.parentToolCallId) {
					return;
				}
				const truncated =
					payload.result.length > 3000 ? `${payload.result.slice(0, 3000)}\n... (truncated)` : payload.result;
				const safe = truncated.split('</tool_result>').join('</tool\u200c_result>');
				const marker = `<tool_result tool="${payload.name}" success="${payload.success}">${safe}</tool_result>\n`;
				patchStream((s) => s + marker);
				upsertLiveBlocks({
					type: 'tool_result',
					name: payload.name,
					result: truncated,
					success: payload.success,
					toolCallId: payload.toolCallId,
				});
			} else if (payload.type === 'tool_render_details') {
				if (!payload.parentToolCallId) {
					upsertLiveBlocks({
						type: 'tool_render_details',
						toolCallId: payload.toolCallId,
						...(payload.name ? { name: payload.name } : {}),
						details: payload.details,
					});
				}
			} else if (payload.type === 'tool_progress') {
				if (!payload.parentToolCallId) {
					upsertLiveBlocks({
						type: 'tool_progress',
						name: payload.name,
						phase: payload.phase,
						detail: payload.detail,
					});
				}
			} else if (
				payload.type === 'team_phase' ||
				payload.type === 'team_task_created' ||
				payload.type === 'team_task_status' ||
				payload.type === 'team_expert_started' ||
				payload.type === 'team_expert_progress' ||
				payload.type === 'team_expert_done' ||
				payload.type === 'team_review' ||
				payload.type === 'team_lead_final' ||
				payload.type === 'team_plan_summary' ||
				payload.type === 'team_preflight_review' ||
				payload.type === 'team_plan_proposed' ||
				payload.type === 'team_plan_decision' ||
				payload.type === 'team_plan_revised'
			) {
				rt.applyTeamPayload(payload);
			} else if (payload.type === 'done') {
				rt.recordThoughtSeconds(payload.threadId, 0.5);
				if (!visible) {
					rt.markThreadUnread(payload.threadId);
				}
				if (payload.usage) {
					rt.setLastTurnUsage(payload.usage);
				}
				delete rt.offThreadStreamDraftsRef.current[payload.threadId];
				// info 终态按线程精确摘除路由与 nonce（多线程并行不影响其他线程）
				rt.ipcInFlightChatThreadIdRef.current.delete(payload.threadId);
				rt.ipcStreamNonceRef.current.delete(payload.threadId);
				// info 本轮结束为终态：清除该线程自动重试进行态（成功/中止均由 done 收尾）
				clearAutoRetryStatus(payload.threadId);
				// info 本轮（含续跑轮）结束：清除该线程续跑流内提示
				rt.setContinuationNoticeByThread?.((prev) => {
					if (!prev[payload.threadId]) {
						return prev;
					}
					const next = { ...prev };
					delete next[payload.threadId];
					return next;
				});

				if (visible) {
					rt.resetStreamingSession({ clearThread: false });
					rt.setStreamingThinking('');
					// info 主轮 done 仅清主轮审批卡（无 agentId）；子任务审批卡（带 agentId）在主轮
					// done 后仍需展示等待用户操作（子任务审批跨轮可达），其生命周期由
					// sub_agent_background_done 终态对账与用户响应按 approvalId 精确清除管理
					rt.setToolApprovalRequest((prev) => (prev && prev.agentId ? prev : null));
					rt.setCfgApprovalRequest(null);
					rt.setMistakeLimitRequest(null);
					rt.setFirstChunkGateRequest(null);
					rt.setPlanQuestionRequestId(null);
					rt.clearStreamingToolPreviewNow();
					rt.resetLiveAgentBlocks();
					rt.setFileChangesDismissed(false);
					rt.setDismissedFiles(new Set());
				}
				rt.clearRootUserInputRequest(payload.threadId);

				const pendingPlan = rt.planBuildPendingMarkerRef.current;
				if (pendingPlan && pendingPlan.threadId === payload.threadId) {
					rt.planBuildPendingMarkerRef.current = null;
					if (pendingPlan.pathKey && rt.shell) {
						void rt.shell.invoke('threads:markPlanExecuted', {
							threadId: pendingPlan.threadId,
							pathKey: pendingPlan.pathKey,
						});
						if (pendingPlan.threadId === rt.currentIdRef.current) {
							rt.setExecutedPlanKeys((prev) =>
								prev.includes(pendingPlan.pathKey) ? prev : [...prev, pendingPlan.pathKey]
							);
						}
					}
				}

				clearPersistedAgentFileChanges(payload.threadId);
				const pendingPatches = payload.pendingAgentPatches;
				if (pendingPatches && pendingPatches.length > 0) {
					rt.setAgentReviewPendingByThread((prev) => ({
						...prev,
						[payload.threadId]: pendingPatches,
					}));
				}

				const fullText = payload.text ?? '';
				const textForPlanMarkers = flattenAssistantTextPartsForSearch(fullText);
				if (visible) {
					rt.setMessages((messages) => {
						const last = messages[messages.length - 1];
						// info 终态状态随 done 下发：同内容尾消息需补写状态，否则中止标记要等回读才出现
						const terminalStatus = payload.terminalStatus;
						if (last?.role === 'assistant' && last.content === fullText) {
							if (terminalStatus && last.status !== terminalStatus) {
								return [...messages.slice(0, -1), { ...last, status: terminalStatus }];
							}
							return messages;
						}
						return [
							...messages,
							{ role: 'assistant', content: fullText, ...(terminalStatus ? { status: terminalStatus } : {}) },
						];
					});
					// info 终答已落位当前视图：同步绑定线程，保持 currentId 与 messagesThreadId 一致
					rt.setMessagesThreadId(payload.threadId);

					const question = parseQuestions(textForPlanMarkers);
					if (question) {
						rt.setPlanQuestion(question);
						rt.setPlanQuestionRequestId(null);
					} else {
						rt.setPlanQuestion(null);
						rt.setPlanQuestionRequestId(null);
					}

					const executionTodos = extractLastTodosFromContent(fullText);
					const plan = parsePlanDocument(textForPlanMarkers);
					if (plan) {
						// info 重解析的计划可能把状态重置为制定时值：叠加执行态 TodoWrite 状态后再落库
						const mergedPlan: ParsedPlan = {
							...plan,
							todos: overlayPlanTodoStatuses(plan.todos, executionTodos),
						};
						rt.setParsedPlan(mergedPlan);
						const filename = generatePlanFilename(mergedPlan.name);
						const markdown = toPlanMd(mergedPlan);
						if (rt.shell) {
							void (async () => {
								const result = (await rt.shell!.invoke('plan:save', {
									filename,
									content: markdown,
									workspaceRoot: rt.workspaceRoot ?? '',
								})) as
									| { ok: true; path: string; relPath?: string }
									| { ok: false };
								if (result.ok) {
									rt.setPlanFilePath(result.path);
									rt.setPlanFileRelPath(result.relPath ?? null);
								}
								await rt.shell!.invoke('plan:saveStructured', {
									threadId: payload.threadId,
									plan: {
										title: mergedPlan.name,
										steps: mergedPlan.todos.map((todo) => ({
											id: todo.id,
											title: todo.content.split(':')[0]?.trim() ?? todo.content,
											description: todo.content,
											status: todo.status,
										})),
										updatedAt: Date.now(),
									},
								});
							})();
						}
					} else if (executionTodos && executionTodos.length > 0) {
						// info 终答未含计划文档但有执行态 TODO：回写既有计划状态并持久化
						rt.reconcilePlanFromExecutionTodos(executionTodos);
					}
				}

				// info 终态语义：仍有后台任务/待投递结果时不呈现「已完成」——重挂等待态与在途路由，
				// info 由后续 async_job_update / queue_dispatched 事件接续渲染，消除「已结束又插入新轮」的割裂
				// info 同时单独标记「等后台任务」：该状态壳头改显示「后台任务运行中」而非转圈「正在分析…」，
				// info 否则常驻后台命令（如 dev server）会把壳头永久钉在 pending
				rt.markAwaitingAsyncWork(payload.threadId, payload.awaitingAsyncWork === true);
				if (payload.awaitingAsyncWork === true) {
					rt.ipcInFlightChatThreadIdRef.current.add(payload.threadId);
					if (payload.threadId === rt.currentIdRef.current) {
						rt.setAwaitingReply(true);
						rt.setStreamingThreadId(payload.threadId);
					}
				}

				// info done 终态刷新携带 preserveTrailingFinal：落库写队列时序造成的旧转录
				// info 若缺本轮终答则保留当前视图（终答刚本地追加），防结果展示为空白
				void rt.loadMessages(payload.threadId, undefined, { preserveTrailingFinal: true });
				void rt.refreshThreads();
			} else if (payload.type === 'error') {
				rt.recordThoughtSeconds(payload.threadId, 0.3);
				if (!visible) {
					rt.markThreadUnread(payload.threadId);
				}
				rt.planBuildPendingMarkerRef.current = null;
				delete rt.offThreadStreamDraftsRef.current[payload.threadId];
				// info 终态按线程精确摘除路由与 nonce（多线程并行不影响其他线程）
				rt.ipcInFlightChatThreadIdRef.current.delete(payload.threadId);
				rt.ipcStreamNonceRef.current.delete(payload.threadId);
				// info 失败为终态：清除该线程自动重试进行态，避免状态行残留
				clearAutoRetryStatus(payload.threadId);
				// info 出错即终态：摘掉「等后台任务」标记，避免壳头停在等待态
				rt.markAwaitingAsyncWork(payload.threadId, false);
				rt.clearRootUserInputRequest(payload.threadId);
				if (visible) {
					rt.resetStreamingSession({ clearThread: false });
					rt.setStreamingThinking('');
					// info 主轮 error 同 done 语义：仅清主轮审批卡，子任务审批卡（带 agentId）保留
					// 等待用户操作（子任务审批跨轮可达），终态对账负责后续清除
					rt.setToolApprovalRequest((prev) => (prev && prev.agentId ? prev : null));
					rt.setCfgApprovalRequest(null);
					rt.setMistakeLimitRequest(null);
					rt.setFirstChunkGateRequest(null);
					rt.setPlanQuestionRequestId(null);
					rt.clearStreamingToolPreviewNow();
					rt.resetLiveAgentBlocks();
					// info 失败轮错误消息：与主进程落库形态一致（友好文案 + 上游详情），
					// info 标记 status=failed 以复用既有错误气泡与「重试本轮」入口，并保留结构化错误元信息
					const errorMessage = translateChatError(payload.message, rt.t);
					const errorDetail = payload.detail?.trim();
					const errorContent = errorDetail ? `${errorMessage}\n\n${errorDetail}` : errorMessage;
					const errorInfo: ChatMessageErrorInfo = {
						...(payload.statusCode !== undefined ? { statusCode: payload.statusCode } : {}),
						...(payload.errorCode ? { code: payload.errorCode } : {}),
						...(payload.retryable !== undefined ? { retryable: payload.retryable } : {}),
						...(errorDetail ? { detail: errorDetail } : {}),
						...(payload.kind ? { kind: payload.kind } : {}),
						...(payload.resetsAtMs !== undefined ? { resetsAtMs: payload.resetsAtMs } : {}),
						...(payload.retryAfterMs !== undefined
							? { retryAfterMs: payload.retryAfterMs }
							: {}),
					};
					rt.setMessages((messages) => {
						const last = messages[messages.length - 1];
						if (
							last?.role === 'assistant' &&
							last.status === 'failed' &&
							last.content === errorContent
						) {
							return messages;
						}
						return [
							...messages,
							{
								role: 'assistant',
								content: errorContent,
								status: 'failed',
								...(Object.keys(errorInfo).length > 0 ? { error: errorInfo } : {}),
							},
						];
					});
					// info 错误行已落位当前视图：同步绑定线程，避免报错后 messagesThreadId 仍为 null
					// info 导致「加载消息 / Plan 对账」两个 effect 永久互相激活触发 Maximum update depth
					rt.setMessagesThreadId(payload.threadId);
					// info 立即回读线程消息：主进程已在推 error 前落库 partial 与错误原因行，
					// info 刷新后已流出内容随错误气泡一并展示（否则内容丢失、需切出切回才恢复）
					void rt.loadMessages(payload.threadId);
				} else {
					void rt.loadMessages(payload.threadId);
				}
				void rt.refreshThreads();
			}
		});

		return () => {
			unsub();
			// info T24 防御 tick 清理（防卸载后仍扫描）
			window.clearInterval(acpDefenseTimer);
			// info 退订时清掉挂起的节流计时器（防卸载后仍触发 refreshThreads）
			if (refreshThreadsTimer !== null) {
				clearTimeout(refreshThreadsTimer);
				refreshThreadsTimer = null;
			}
		};
	}, [runtime.shell]);

	// info 挂载兜底：订阅建立即以当前线程拉取一次待决交互（审批/提问等门卡补渲染，
	// 幂等去重由宿主 hydrate 保证），覆盖「门事件已丢、焦点后才就绪」的恢复窗口
	useEffect(() => {
		const rt = runtimeRef.current;
		rt.recoverPendingInteractions(rt.currentIdRef.current);
	}, []);
}
