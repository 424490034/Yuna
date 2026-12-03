/**
 * Harness 对话视图：orchestrator 主会话镜像 + 调度事件卡时间线
 * 数据：GET sessions 绑定线程 → threads:messages + 流式订阅（复用侧边会话栈）
 * 事件：GET events 1s 增量轮询 → 决策/工单/结果卡注入时间线
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { UIEvent as ReactUIEvent } from 'react';
import { useSideConversationChat } from '../../../yuna/hooks/sideConversationChat/useSideConversationChat';
import { useI18n } from '../../../yuna/i18n';
import { useSuperAgentPoll } from '../../hooks/useSuperAgentPoll';
import { useHarnessEvents } from '../../hooks/useHarnessEvents';
import {
	buildConversationTimeline,
	type LocalSentEntry,
} from '../../hooks/useHarnessConversationTimeline';
import { readConvState, writeConvState } from '../../hooks/useHarnessViewState';
import { useHarnessGates } from '../../hooks/useHarnessGates';
import { HarnessGateCards } from './HarnessGateCards';
import { TimelineRow } from './HarnessTimelineRow';
import { openWorkspaceFileRel } from '../../utils/openWorkspaceFile';

/** 会话线程绑定轮询间隔（毫秒） */
const SESSIONS_POLL_MS = 4_000;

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
	const sessions = useSuperAgentPoll('GET sessions', { intervalMs: SESSIONS_POLL_MS });
	/** 引擎事件流 */
	const harnessEvents = useHarnessEvents(true);
	/** orchestrator 线程 id（未就绪前 null，不拉消息） */
	const orchestratorThreadId = sessions.data?.orchestrator.threadId ?? null;
	/** 工单 → worker 线程 id 映射（工单卡展开执行会话用） */
	const workerThreadById = useMemo(
		() =>
			new Map(
				(sessions.data?.workers ?? []).flatMap((worker) =>
					worker.ticketId && worker.threadId ? [[worker.ticketId, worker.threadId] as const] : [],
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
	const { gates, refresh: refreshGates } = useHarnessGates(shell, gateThreadIds);
	/** orchestrator 会话（复用侧边会话栈：消息 + 流式，不经全局 store） */
	const chat = useSideConversationChat({
		shell,
		threadId: orchestratorThreadId,
		deps: { t, defaultModel: '', modelEntries: [] },
	});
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
			writeConvState({ expanded: [...expandedKeysRef.current], scrollTop: top });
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
			writeConvState({ expanded: [...next], scrollTop: savedScrollRef.current });
			return next;
		});
	}, []);
	/** 空态：无会话绑定且无事件 */
	const empty = timeline.length === 0;

	return (
		<div className="harness-conv">
			<div className="harness-conv-scroll" ref={scrollRef} onScroll={handleScroll}>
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
						/>
					))
				)}
				<HarnessGateCards
					gates={gates}
					threadLabelOf={threadLabelOf}
					onRefresh={refreshGates}
				/>
				{chat.isStreaming ? (
					<div className="harness-conv-streaming" role="status">
						{chat.liveStream.text ? (
							<span className="harness-conv-livetext">{chat.liveStream.text.slice(-600)}</span>
						) : (
							<>
								<span className="harness-inline-spinner" aria-hidden />
								<span>调度助理正在处理…</span>
							</>
						)}
					</div>
				) : null}
				{harnessEvents.error ? (
					<div className="harness-conv-streamerr">事件流暂不可达：{harnessEvents.error}</div>
				) : null}
			</div>
		</div>
	);
}

