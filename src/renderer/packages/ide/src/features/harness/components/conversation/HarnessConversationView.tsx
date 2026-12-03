/**
 * Harness 对话视图：orchestrator 主会话镜像 + 调度事件卡时间线
 * 数据：GET sessions 绑定线程 → threads:messages + 流式订阅（复用侧边会话栈）
 * 事件：GET events 1s 增量轮询 → 决策/工单/结果卡注入时间线
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { UIEvent as ReactUIEvent } from 'react';
import { useSideConversationChat } from '../../../yuna/hooks/sideConversationChat/useSideConversationChat';
import { useI18n } from '../../../yuna/i18n';
import { useTurnActions } from '../../../yuna/hooks/useTurnActions';
import { useRewindSession } from '../../../yuna/hooks/useRewindSession';
import { RewindPanel } from '../../../yuna/components/panel/RewindPanel';
import { showStatusToast } from '../../../yuna/utils/statusToastStore';
import { userMessageToSegments, newSegmentId } from '../../../yuna/utils/composerSegments';
import { partsToSegments, type UserMessagePart } from '../../../yuna/utils/messageParts';
import type { TurnActionId, TurnActionMenuItem } from '../../../yuna/utils/turnActionsCore';
import { useSuperAgentPoll } from '../../hooks/useSuperAgentPoll';
import { useHarnessEvents } from '../../hooks/useHarnessEvents';
import {
	buildConversationTimeline,
	type LocalSentEntry,
} from '../../hooks/useHarnessConversationTimeline';
import { readConvState, writeConvState } from '../../hooks/useHarnessViewState';
import { useHarnessGates } from '../../hooks/useHarnessGates';
import { useHarnessComposerEnv } from '../../hooks/useHarnessComposerEnv';
import { knownSlashCommandNames } from '../../../yuna/utils/composerSlashCommands';
import { composerSegmentsStore } from '../../../yuna/utils/composerStore';
import { ComposerActionsProvider } from '../../../yuna/components/shell/ComposerActionsContext';
import { useSuperAgentAction } from '../../hooks/useSuperAgentAction';
import { HarnessGateCards } from './HarnessGateCards';
import { HarnessLiveTail } from './HarnessLiveTail';
import { TimelineRow } from './HarnessTimelineRow';
import { openWorkspaceFileRel } from '../../utils/openWorkspaceFile';

/** 会话线程绑定轮询间隔（毫秒） */
const SESSIONS_POLL_MS = 4_000;

/** 输入片段作用域（与 HarnessComposer 保持一致，编辑/命令填入草稿共用） */
const HARNESS_SCOPE = 'harness:home';

/** 视图属性 */
export interface HarnessConversationViewProps {
	/** 本地乐观发送记录（composer 上抛） */
	localSent: LocalSentEntry[];
	/** 打开控制台执行页 */
	onOpenExecution?: () => void;
}

/** Harness 对话视图组件 */
export function HarnessConversationView({
	localSent,
	onOpenExecution,
}: HarnessConversationViewProps) {
	const { t } = useI18n();
	/** shell 通道（与 IDE 窗口同源） */
	const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
	/** 会话绑定（orchestrator 逻辑键 → 真实线程 id） */
	const sessions = useSuperAgentPoll('GET sessions', {
		intervalMs: SESSIONS_POLL_MS,
	});
	/** 引擎事件流 */
	const harnessEvents = useHarnessEvents(true);
	/** orchestrator 线程 id（未就绪前 null，不拉消息） */
	const orchestratorThreadId = sessions.data?.orchestrator.threadId ?? null;
	/** 工单 → worker 线程 id 映射（工单卡展开执行会话用） */
	const workerThreadById = useMemo(
		() =>
			new Map(
				(sessions.data?.workers ?? []).flatMap((worker) =>
					worker.ticketId && worker.threadId
						? [[worker.ticketId, worker.threadId] as const]
						: [],
				),
			),
		[sessions.data?.workers],
	);
	/** 工单 → 标题映射（门来源标注用） */
	const ticketTitleById = useMemo(
		() =>
			new Map(
				(sessions.data?.workers ?? []).flatMap((worker) =>
					worker.ticketId && worker.ticketTitle
						? [[worker.ticketId, worker.ticketTitle] as const]
						: [],
				),
			),
		[sessions.data?.workers],
	);
	/** 线程 → 显示名（门来源标注：调度助理 / 工单标题） */
	const threadLabelOf = useCallback(
		(threadId: string) => {
			for (const [ticketId, workerThreadId] of workerThreadById) {
				if (workerThreadId === threadId) {
					return ticketTitleById.get(ticketId) ?? threadId;
				}
			}
			return '调度助理';
		},
		[workerThreadById, ticketTitleById],
	);
	/** 门轮询线程集合（orchestrator + 全部 worker 真实线程） */
	const gateThreadIds = useMemo(() => {
		const ids = orchestratorThreadId ? [orchestratorThreadId] : [];
		for (const threadId of workerThreadById.values()) {
			ids.push(threadId);
		}
		return ids;
	}, [orchestratorThreadId, workerThreadById]);
	/** 挂起交互门（审批/提问/错误上限等；复用 IDE 门快照通道） */
	const { gates, refresh: refreshGates } = useHarnessGates(
		shell,
		gateThreadIds,
	);
	/** orchestrator 会话（复用侧边会话栈：消息 + 流式，不经全局 store） */
	const chat = useSideConversationChat({
		shell,
		threadId: orchestratorThreadId,
		deps: { t, defaultModel: '', modelEntries: [] },
	});
	/** composer 环境（agentCustomization 同源；派生已知斜杠命令名单） */
	const composerEnv = useHarnessComposerEnv();
	const knownSlashCommands = useMemo(
		() =>
			knownSlashCommandNames(
				composerEnv.composerSettings.mergedAgentCustomization.commands,
			),
		[composerEnv],
	);
	/** harness 输入作用域动作集（命令卡「运行」填入草稿） */
	const scopedSegments = useMemo(
		() => composerSegmentsStore.forScope(HARNESS_SCOPE),
		[],
	);
	/** 命令卡「运行」：harness 无终端会话，填入草稿由用户确认后发送 */
	const handleRunCommand = useCallback(
		(cmd: string) => {
			const text = typeof cmd === 'string' ? cmd.trim() : '';
			if (!text) {
				return;
			}
			scopedSegments.setMain((prev) => [
				...prev,
				{
					id: newSegmentId(),
					kind: 'text',
					text: `${prev.length > 0 ? '\n' : ''}${text}`,
				},
			]);
		},
		[scopedSegments],
	);
	/** 回退编排（thread:rewind / thread:restoreLeaf / thread:forkFrom；草稿走 harness 作用域） */
	const rewindSession = useRewindSession({
		threadId: orchestratorThreadId,
		messages: chat.messages,
		getDraftSegments: () => scopedSegments.getMain(),
		restoreDraft: (segments) => scopedSegments.setMain(segments),
		onReloadMessages: () => chat.reload(),
		// info 分叉线程脱离 superagent runtime：跳转 IDE 主窗口该线程查看
		onOpenThread: (forkedThreadId) => {
			void window.electron?.ide?.openWindow({ jump: { target: 'ide', threadId: forkedThreadId } });
		},
		t,
		shell,
	});
	/** 编辑重发降级「填入草稿」：parts 结构化优先，文本回落斜杠解析 */
	const fillDraftFromMessage = useCallback(
		(content: string, parts?: UserMessagePart[]) => {
			const segments =
				parts && parts.length > 0
					? partsToSegments(parts)
					: userMessageToSegments(content, undefined, knownSlashCommands);
			scopedSegments.setMain(segments);
		},
		[knownSlashCommands, scopedSegments],
	);
	/** 重试本轮：orchestrator 线程原样重发（chat:send 直发；流式中由可用性禁用） */
	const handleRetryTurn = useCallback(
		(content: string, parts?: UserMessagePart[]) => {
			const segments =
				parts && parts.length > 0
					? partsToSegments(parts)
					: userMessageToSegments(content, undefined, knownSlashCommands);
			void chat.send(content, { segments });
		},
		[chat, knownSlashCommands],
	);
	/** 消息动作编排（复制/编辑/重试/继续/回退/分叉统一出口） */
	const turnActions = useTurnActions({
		t,
		messages: chat.messages,
		awaitingReply: chat.isStreaming,
		shell,
		onEditResend: (_index, content, parts) => fillDraftFromMessage(content, parts),
		onRetryTurn: (_index, content, parts) => handleRetryTurn(content, parts),
		onContinueTurn: () => void chat.continueTurn(),
		onRewind: rewindSession.open,
		onFork: (messageId) => void rewindSession.forkFrom(messageId),
	});
	/** 转工单重试（新工单走 intake 受理，与 composer 发送同路径） */
	const [retryTicketState, retryTicketSend] = useSuperAgentAction('POST triggers/human');
	const handleRetryTicket = useCallback(
		async (text: string) => {
			if (chat.isStreaming || retryTicketState.busy) {
				showStatusToast({ message: t('agent.turnActions.retryTicketBusy') });
				return;
			}
			const result = await retryTicketSend({ body: { text } });
			if (result) {
				showStatusToast({ message: t('agent.turnActions.retryTicketQueued') });
			} else if (retryTicketState.error) {
				showStatusToast({
					message: t('agent.turnActions.retryTicketBusy'),
				});
			}
		},
		[chat.isStreaming, retryTicketSend, retryTicketState.busy, retryTicketState.error, t],
	);
	/** 取时间线条目的消息动作清单（非消息条目返回空） */
	const actionsForItem = useCallback(
		(item: (typeof timeline)[number]): TurnActionMenuItem[] => {
			if (
				(item.kind === 'user' || item.kind === 'assistant' || item.kind === 'automation') &&
				typeof item.chatIndex === 'number'
			) {
				return turnActions.actionsFor(item.chatIndex);
			}
			return [];
		},
		[turnActions],
	);
	/** 执行时间线条目的消息动作 */
	const runItemAction = useCallback(
		(item: (typeof timeline)[number], action: TurnActionId) => {
			if (
				(item.kind === 'user' || item.kind === 'assistant' || item.kind === 'automation') &&
				typeof item.chatIndex === 'number'
			) {
				turnActions.runAction(item.chatIndex, action);
			}
		},
		[turnActions],
	);
	/** 转工单重试目标文本（任意用户条目原文：trigger 事件、落库消息与本地乐观发送同语义） */
	const retryTicketTextOf = useCallback(
		(item: (typeof timeline)[number]): string | null => {
			if (item.kind === 'user' && item.text.trim()) {
				return item.text;
			}
			return null;
		},
		[],
	);
	/** 时间线（线程消息 + 事件卡 + 本地乐观发送） */
	const timeline = useMemo(
		() =>
			buildConversationTimeline({
				messages: chat.messages,
				events: harnessEvents.events,
				localSent,
			}),
		[chat.messages, harnessEvents.events, localSent],
	);
	/** 时间线滚动容器 */
	const scrollRef = useRef<HTMLDivElement | null>(null);
	/** 首屏锚点恢复标记（恢复过一次后不再干预） */
	const restoredRef = useRef(false);
	/** 持久化的滚动位置（切页前所在位置；0 表示在底部） */
	const savedScrollRef = useRef(readConvState().scrollTop);
	/** 自动贴底 / 首屏锚点恢复：条目变化时滚到最新（用户上翻时不打扰） */
	const prevCountRef = useRef(0);
	useEffect(() => {
		if (timeline.length === prevCountRef.current) {
			return;
		}
		prevCountRef.current = timeline.length;
		const container = scrollRef.current;
		if (!container) {
			return;
		}
		// info 首次有内容时恢复切页前锚点；无锚点（原来就在底部）或已恢复过则贴底
		if (!restoredRef.current && timeline.length > 0) {
			restoredRef.current = true;
			if (savedScrollRef.current > 0) {
				container.scrollTop = savedScrollRef.current;
				return;
			}
		}
		container.scrollTop = container.scrollHeight;
	}, [timeline]);
	/** 滚动时记录位置（节流写 sessionStorage，避免每次滚动事件都写盘） */
	const lastWriteRef = useRef(0);
	const handleScroll = useCallback((event: ReactUIEvent<HTMLDivElement>) => {
		const top = event.currentTarget.scrollTop;
		savedScrollRef.current = top;
		const now = Date.now();
		if (now - lastWriteRef.current > 600) {
			lastWriteRef.current = now;
			writeConvState({
				expanded: [...expandedKeysRef.current],
				scrollTop: top,
			});
		}
	}, []);
	/** 文件 chip 点击打开（复用工作区探测工具） */
	const handleFileClick = useCallback(
		(rel: string) => {
			void openWorkspaceFileRel(shell, [], rel);
		},
		[shell],
	);
	/** 持久化折叠态（自动化轮次 + 事件卡执行会话）：初始化自 sessionStorage */
	const [expandedKeys, setExpandedKeys] = useState<Set<string>>(
		() => new Set(readConvState().expanded),
	);
	/** 折叠键镜像（滚动节流写入用，避免回调闭包过期） */
	const expandedKeysRef = useRef(expandedKeys);
	useEffect(() => {
		expandedKeysRef.current = expandedKeys;
	}, [expandedKeys]);
	/** 统一切换折叠态（自动化轮次与事件卡共用键空间；切换即落 sessionStorage） */
	const toggleExpanded = useCallback((key: string) => {
		setExpandedKeys((prev) => {
			const next = new Set(prev);
			if (next.has(key)) {
				next.delete(key);
			} else {
				next.add(key);
			}
			writeConvState({
				expanded: [...next],
				scrollTop: savedScrollRef.current,
			});
			return next;
		});
	}, []);
	/** 空态：无会话绑定且无事件 */
	const empty = timeline.length === 0;
	// info 流式时间戳（HarnessLiveTail 思考耗时用）：render 期间幂等写入 ref（空/非空沿打点）
	const streamStartedAtRef = useRef<number | null>(null);
	const firstTokenAtRef = useRef<number | null>(null);
	if (chat.isStreaming) {
		if (streamStartedAtRef.current == null) {
			streamStartedAtRef.current = Date.now();
		}
		if (firstTokenAtRef.current == null && chat.liveStream.text.trim()) {
			firstTokenAtRef.current = Date.now();
		}
	} else {
		streamStartedAtRef.current = null;
		firstTokenAtRef.current = null;
	}
	// info orchestrator 线程挂起门存在时轮已挂起（无流式产出），隐藏 live 尾部避免流式假象
	const orchestratorGateActive = gates.some(
		(gate) => gate.threadId === orchestratorThreadId,
	);
	// info 对话区 ComposerActions：仅服务消息内联交互（widget 追问 onSendText → orchestrator 线程直发）
	const conversationActions = useMemo(
		() => ({
			onSend: () => undefined,
			onSendText: (text: string) => {
				void chat.send(text);
			},
			onAbort: () => undefined,
			onNewThread: () => undefined,
			onExplorerOpenFile: (rel: string) => handleFileClick(rel),
		}),
		[chat, handleFileClick],
	);

	return (
		<div className="harness-conv">
			<ComposerActionsProvider value={conversationActions}>
				<div
					className="harness-conv-scroll"
					ref={scrollRef}
					onScroll={handleScroll}
				>
					{empty ? (
						<div className="harness-placeholder">
							<span className="tag">对话流</span>
							<span>
								对整体说一句任务请求，调度助理会评估并按需开工单；受理、决策、执行进展都会在这里实时呈现。
							</span>
						</div>
					) : (
						timeline.map((item) => (
							<TimelineRow
								key={item.key}
								item={item}
								expanded={expandedKeys.has(item.key)}
								onToggleAutomation={toggleExpanded}
								onToggleCard={toggleExpanded}
								cardExpanded={expandedKeys.has(item.key)}
								onFileClick={handleFileClick}
								onOpenExecution={onOpenExecution}
								shell={shell}
								workerThreadById={workerThreadById}
								knownSlashCommands={knownSlashCommands}
								onRunCommand={handleRunCommand}
								actions={actionsForItem(item)}
								onAction={(action) => runItemAction(item, action)}
								retryTicketText={retryTicketTextOf(item)}
								retryTicketBusy={retryTicketState.busy || chat.isStreaming}
								onRetryTicket={(text) => void handleRetryTicket(text)}
							/>
						))
					)}
					<HarnessGateCards
						gates={gates}
						threadLabelOf={threadLabelOf}
						onRefresh={refreshGates}
					/>
					{chat.isStreaming && !orchestratorGateActive ? (
						<div className="harness-conv-streaming">
							<HarnessLiveTail
								t={t}
								live={chat.liveStream}
								awaitingReply={chat.isStreaming}
								startedAt={streamStartedAtRef.current}
								firstTokenAt={firstTokenAtRef.current}
								onOpenAgentFile={handleFileClick}
								onRunCommand={handleRunCommand}
							/>
							<button
								type="button"
								className="harness-conv-stopbtn"
								onClick={() => void chat.stop()}
							>
								{t('app.stopGeneration')}
							</button>
						</div>
					) : null}
					{harnessEvents.error ? (
						<div className="harness-conv-streamerr">
							事件流暂不可达：{harnessEvents.error}
						</div>
					) : null}
				</div>
				{rewindSession.panel ? (
					<RewindPanel
						messages={chat.messages}
						startIndex={rewindSession.panel.startIndex}
						t={t}
						busy={rewindSession.busy}
						onConfirm={(index) => void rewindSession.confirm(index)}
						onCancel={rewindSession.close}
					/>
				) : null}
			</ComposerActionsProvider>
		</div>
	);
}
