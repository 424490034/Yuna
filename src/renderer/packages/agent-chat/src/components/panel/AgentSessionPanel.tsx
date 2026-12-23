import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { AgentLifecycleStatus, AgentSessionSnapshotAgent } from '../../types/agentSessionTypes';
import type { TFunction } from '../../i18n';
import { useI18nOptional } from '../../i18n';
import {
	formatSessionAbsoluteTime,
	formatSessionRelativeTime,
	formatSessionUsageSummary,
} from '../../utils/agentSessionRowSummary';
import { ChatMarkdown } from './ChatMarkdown';
import { AgentReadOnlyBadge } from './AgentReadOnlyBadge';
import { AgentStructuredResultCard } from './AgentStructuredResultCard';
import { SessionActivityPanel } from './SessionActivityPanel';
import { IconArchive, IconCheckCircle, IconCloseSmall, IconPause, IconStop, IconSync } from '../common/icons';
import type { AgentSessionState } from '../../hooks/useAgentSession';
import type { TurnTokenUsage } from '../../types/ipcTypes';
import { hasSubAgentContent } from '../../utils/subAgentChatProjection';

type Props = {
	t: TFunction;
	session: AgentSessionState | null;
	threadId: string | null;
	onClose: () => void;
	workspaceRoot?: string | null;
	onOpenAgentFile?: (
		relPath: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: { diff?: string | null; allowReviewActions?: boolean }
	) => void;
	revertedPaths?: ReadonlySet<string>;
	revertedChangeKeys?: ReadonlySet<string>;
	/** 发送后续消息（运行中排队；返回是否成功，失败时保留输入） */
	onSendAgentInput?: (agentId: string, message: string, interrupt: boolean) => Promise<boolean>;
	/** 等待运行结束（超时/完成由 toast 反馈） */
	onWaitAgent?: (agentId: string) => Promise<boolean>;
	/** 恢复终态会话 */
	onResumeAgent?: (agentId: string) => Promise<boolean>;
	/** 关闭运行中会话 */
	onCloseAgent?: (agentId: string) => Promise<boolean>;
	/** 打开 transcript 文件（仅 transcriptPath 存在时渲染入口） */
	onOpenAgentTranscript?: (absPath: string) => void;
	/** 主动拉取当前线程会话快照（挂载/线程切换时刷新，兜住被动推送错过的后台收尾） */
	onRefreshAgentSession?: (threadId: string) => Promise<void> | void;
	/** 切换当前展示的子任务（顶部任务导航 chips 点击；未传则不渲染导航） */
	onSelectAgent?: (agentId: string) => void;
};

/** 状态文案 */
function statusLabel(t: TFunction, status: AgentLifecycleStatus): string {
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

/** 状态图标（标题行 lead 用） */
function agentStatusIcon(status: AgentLifecycleStatus) {
	switch (status) {
		case 'running':
			return <IconSync className="ref-agent-session-status-icon is-spin" />;
		case 'waiting_input':
			return <IconPause className="ref-agent-session-status-icon" />;
		case 'completed':
			return <IconCheckCircle className="ref-agent-session-status-icon" />;
		case 'failed':
			return <IconCloseSmall className="ref-agent-session-status-icon" />;
		case 'stopped':
			return <IconStop className="ref-agent-session-status-icon" />;
		case 'closed':
			return <IconArchive className="ref-agent-session-status-icon" />;
		default:
			return <IconCheckCircle className="ref-agent-session-status-icon" />;
	}
}

/** 运行耗时文案（秒/分/时） */
function formatElapsedMs(ms: number): string {
	if (!Number.isFinite(ms) || ms <= 0) {
		return '';
	}
	const totalSeconds = Math.floor(ms / 1000);
	if (totalSeconds < 60) {
		return `${totalSeconds}s`;
	}
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	if (minutes < 60) {
		return `${minutes}m${seconds}s`;
	}
	const hours = Math.floor(minutes / 60);
	return `${hours}h${minutes % 60}m`;
}

/** 当前选中的子任务（无显式选中时回落最近更新的条目） */
function latestAgent(session: AgentSessionState | null): AgentSessionSnapshotAgent | null {
	const selected = session?.selectedAgentId ? session.agentsById[session.selectedAgentId] : null;
	if (selected) {
		return selected;
	}
	return Object.values(session?.agentsById ?? {}).sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
}

export const AgentSessionPanel = memo(function AgentSessionPanel({
	t,
	session,
	threadId,
	onClose,
	workspaceRoot = null,
	onOpenAgentFile,
	revertedPaths,
	revertedChangeKeys,
	onSendAgentInput,
	onWaitAgent,
	onResumeAgent,
	onCloseAgent,
	onOpenAgentTranscript,
	onRefreshAgentSession,
	onSelectAgent,
}: Props) {
	// info 挂载与线程切换时主动拉取会话快照：后台子任务常在主轮 completed 后才收尾，
	// info 被动的 agent_session_sync 推送可能已错过，重开抽屉时必须补一次拉取
	useEffect(() => {
		if (!threadId || !onRefreshAgentSession) {
			return;
		}
		void onRefreshAgentSession(threadId);
	}, [threadId, onRefreshAgentSession]);

	const selectedAgent = latestAgent(session);
	// info 当前界面语言：缺少 I18nProvider 时回落简体中文，用于日期格式
	const locale = useI18nOptional()?.locale ?? 'zh-CN';
	// info 子任务导航 chips：多个子任务时顶部横向切换（数据源与卡片投影同口径，过滤宿主条目）
	const navAgents = useMemo(() => {
		const candidates = Object.values(session?.agentsById ?? {})
			.filter((agent) => agent.parentAgentId === null && hasSubAgentContent(agent))
			.sort((a, b) => a.startedAt - b.startedAt);
		const scope = session?.navScopeAgentIds ?? null;
		if (!scope || scope.length === 0) {
			return candidates;
		}
		// info 卡片分组作用域生效时仅保留同组子任务
		const scopeSet = new Set(scope);
		const scoped = candidates.filter((agent) => scopeSet.has(agent.id));
		// info 当前选中不在作用域内时补入，避免详情与切换列表脱节
		if (selectedAgent && !scopeSet.has(selectedAgent.id)) {
			scoped.push(selectedAgent);
		}
		return scoped;
	}, [session, selectedAgent]);

	// info 会话列表行摘要：相对更新时间与用量一次性计算，避免渲染路径重复格式化
	const rowSummaries = useMemo(() => {
		const now = Date.now();
		const summaries = new Map<string, { timeLabel: string; timeTitle: string; usageLabel: string }>();
		for (const agent of navAgents) {
			summaries.set(agent.id, {
				timeLabel: formatSessionRelativeTime({ updatedAt: agent.updatedAt, now, t, locale }),
				timeTitle: formatSessionAbsoluteTime(agent.updatedAt, locale),
				usageLabel: formatSessionUsageSummary(agent.usage, t),
			});
		}
		return summaries;
	}, [navAgents, t, locale]);

	const isWorking = selectedAgent?.status === 'running' || selectedAgent?.status === 'waiting_input';
	const liveThinking = selectedAgent?.liveThinking?.trim() ?? '';
	// info 运行中实时轨迹：legacy 工具标记正文优先，回退纯文本输出（与主对话 preflight 同口径）
	const livePreflightContent = selectedAgent?.liveAssistantContent?.trim() || selectedAgent?.liveOutput?.trim() || '';
	const sessionMessages = selectedAgent?.messages ?? [];
	// info 终态兜底正文：消息表为空但存档了完整助手内容时仍可回放
	const fallbackOutcomeContent =
		!isWorking && sessionMessages.length === 0 ? (selectedAgent?.lastAssistantFullContent?.trim() ?? '') : '';
	const hasRenderedAssistant = sessionMessages.some((message) => message.role === 'assistant');
	const elapsed = selectedAgent ? formatElapsedMs(selectedAgent.updatedAt - selectedAgent.startedAt) : '';
	const canInteract = Boolean(selectedAgent && threadId);

	const scrollViewportRef = useRef<HTMLDivElement | null>(null);
	const shouldStickToBottomRef = useRef(true);
	const lastAgentIdRef = useRef<string | null>(null);
	const autoScrollFrameRef = useRef<number | null>(null);

	// info 消息流自动置底：切换子任务或用户停留在底部时跟随最新内容
	useEffect(() => {
		const viewport = scrollViewportRef.current;
		if (!viewport || !selectedAgent) {
			return;
		}
		const changedAgent = lastAgentIdRef.current !== selectedAgent.id;
		if (changedAgent || shouldStickToBottomRef.current) {
			shouldStickToBottomRef.current = true;
			if (autoScrollFrameRef.current !== null) {
				cancelAnimationFrame(autoScrollFrameRef.current);
			}
			autoScrollFrameRef.current = requestAnimationFrame(() => {
				viewport.scrollTop = viewport.scrollHeight;
				autoScrollFrameRef.current = null;
			});
		}
		lastAgentIdRef.current = selectedAgent.id;
		return () => {
			if (autoScrollFrameRef.current !== null) {
				cancelAnimationFrame(autoScrollFrameRef.current);
				autoScrollFrameRef.current = null;
			}
		};
	}, [sessionMessages.length, isWorking, livePreflightContent, liveThinking, selectedAgent]);

	/** 记录用户是否仍停留在底部（离开后不再强制跟随） */
	const onTranscriptScroll = () => {
		const viewport = scrollViewportRef.current;
		if (!viewport) {
			return;
		}
		const distanceFromBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
		shouldStickToBottomRef.current = distanceFromBottom <= 24;
	};

	// info 会话交互动作的进行中标记（同一时刻仅允许一个动作）
	const [busyAction, setBusyAction] = useState<'' | 'send' | 'wait' | 'resume' | 'close'>('');
	const [draftText, setDraftText] = useState('');
	const [interrupt, setInterrupt] = useState(false);

	/** 发送后续消息（成功后清空输入；失败由 hook toast 反馈并保留文本） */
	const handleSend = async (): Promise<void> => {
		if (!onSendAgentInput || !selectedAgent || busyAction) {
			return;
		}
		const text = draftText.trim();
		if (!text) {
			return;
		}
		setBusyAction('send');
		try {
			const ok = await onSendAgentInput(selectedAgent.id, text, interrupt);
			if (ok) {
				setDraftText('');
				setInterrupt(false);
			}
		} finally {
			setBusyAction('');
		}
	};

	/** 等待运行结束 */
	const handleWait = async (): Promise<void> => {
		if (!onWaitAgent || !selectedAgent || busyAction) {
			return;
		}
		setBusyAction('wait');
		try {
			await onWaitAgent(selectedAgent.id);
		} finally {
			setBusyAction('');
		}
	};

	/** 恢复终态会话 */
	const handleResume = async (): Promise<void> => {
		if (!onResumeAgent || !selectedAgent || busyAction) {
			return;
		}
		setBusyAction('resume');
		try {
			await onResumeAgent(selectedAgent.id);
		} finally {
			setBusyAction('');
		}
	};

	/** 关闭运行中会话 */
	const handleCloseAgent = async (): Promise<void> => {
		if (!onCloseAgent || !selectedAgent || busyAction) {
			return;
		}
		setBusyAction('close');
		try {
			await onCloseAgent(selectedAgent.id);
		} finally {
			setBusyAction('');
		}
	};

	// info 复用主对话 ChatMarkdown 的公共参数（workspace / 文件动作 / 回滚标记）
	const markdownShared = {
		agentUi: true as const,
		workspaceRoot,
		onOpenAgentFile,
		revertedPaths,
		revertedChangeKeys,
		allowAgentFileActions: true,
		skipPlanTodo: true as const,
	};
	const usage: TurnTokenUsage | null = selectedAgent?.usage
		? {
				inputTokens: selectedAgent.usage.inputTokens,
				outputTokens: selectedAgent.usage.outputTokens,
		  }
		: null;

	return (
		<div className="ref-agent-session-shell">
			{/* 标题栏两行结构：首行标题与关闭常驻，次行状态/用量/操作，窄栏与宽抽屉均不挤压缩放 */}
			<header className="ref-agent-session-panel-head">
				<div className="ref-agent-session-panel-head-row">
					{selectedAgent ? (
						<span className={`ref-agent-session-status-icon-wrap ref-agent-session-status--${selectedAgent.status}`} aria-hidden>
							{agentStatusIcon(selectedAgent.status)}
						</span>
					) : null}
					<strong
						className="ref-agent-session-panel-title"
						title={selectedAgent?.title ?? t('agent.session.emptyTitle')}
					>
						{selectedAgent?.title ?? t('agent.session.emptyTitle')}
					</strong>
					<button
						type="button"
						className="ref-agent-session-panel-close"
						onClick={onClose}
						aria-label={t('common.close')}
						title={t('common.close')}
					>
						<IconCloseSmall />
					</button>
				</div>
				{/* 次行：状态/只读徽章/Token/耗时/完成度 + 会话操作按钮；无内容时不占位 */}
				{selectedAgent ? (
					<div className="ref-agent-session-panel-head-row ref-agent-session-panel-head-row--meta">
						<span className={`ref-agent-session-status ref-agent-session-status--${selectedAgent.status}`}>
							{statusLabel(t, selectedAgent.status)}
						</span>
						{selectedAgent.readOnly ? <AgentReadOnlyBadge label={t('agent.session.readOnly')} /> : null}
						{usage ? (
							<span className="ref-agent-session-usage" title={t('agent.session.usageTitle')}>
								{t('agent.session.usageLabel', {
									input: usage.inputTokens,
									output: usage.outputTokens,
								})}
							</span>
						) : null}
						{elapsed ? <span className="ref-agent-session-usage">{elapsed}</span> : null}
						{isWorking && selectedAgent.completionPercent !== undefined ? (
							<span className="ref-agent-session-progress" title={t('agent.session.progressTitle')}>
								<progress
									className="ref-agent-session-progress-bar"
									value={selectedAgent.completionPercent}
									max={100}
								/>
								<span className="ref-agent-session-progress-label">
									{t('agent.session.progressLabel', { percent: selectedAgent.completionPercent })}
								</span>
							</span>
						) : null}
						{canInteract ? (
							<span className="ref-agent-session-panel-actions">
								{onOpenAgentTranscript && selectedAgent.transcriptPath ? (
									<button
										type="button"
										className="ref-agent-session-action-btn"
										onClick={() => onOpenAgentTranscript(String(selectedAgent.transcriptPath))}
									>
										{t('agent.session.openTranscript')}
									</button>
								) : null}
								{onWaitAgent && isWorking ? (
									<button
										type="button"
										className="ref-agent-session-action-btn"
										disabled={busyAction !== ''}
										onClick={() => void handleWait()}
									>
										{t('agent.session.wait')}
									</button>
								) : null}
								{onResumeAgent && !isWorking ? (
									<button
										type="button"
										className="ref-agent-session-action-btn"
										disabled={busyAction !== ''}
										onClick={() => void handleResume()}
									>
										{t('agent.session.resume')}
									</button>
								) : null}
								{onCloseAgent && isWorking ? (
									<button
										type="button"
										className="ref-agent-session-action-btn"
										disabled={busyAction !== ''}
										onClick={() => void handleCloseAgent()}
									>
										{t('agent.session.close')}
									</button>
								) : null}
							</span>
						) : null}
					</div>
				) : null}
			</header>

			{/* 会话活动分区：插件登记的活动源（如电脑控制操作过的应用） */}
			<SessionActivityPanel
				threadId={threadId}
				workspaceRoot={workspaceRoot}
				t={t}
				dismissOverlay={onClose}
			/>

			{/* 子任务切换：横向 chips（多任务时可切换，单任务不渲染） */}
			{navAgents.length > 1 ? (
				<div className="ref-agent-session-agent-list" role="listbox" aria-label={t('agent.session.kicker')}>
					{navAgents.map((agent) => {
						const rowSelected = agent.id === selectedAgent?.id;
						const canPick = Boolean(onSelectAgent);
						// info 当前行的摘要数据（时间 / 用量）
						const summary = rowSummaries.get(agent.id);
						return (
							<button
								key={agent.id}
								type="button"
								role="option"
								aria-selected={rowSelected}
								disabled={!canPick}
								title={agent.title}
								className={`ref-agent-session-agent-row ${rowSelected ? 'is-active' : ''}`}
								onClick={() => onSelectAgent?.(agent.id)}
							>
								<span
									className={`ref-agent-session-agent-row-lead ref-agent-session-status--${agent.status}`}
									aria-hidden
								>
									{agentStatusIcon(agent.status)}
								</span>
								<span className="ref-agent-session-agent-row-main">
									<span className="ref-agent-session-agent-row-title">{agent.title}</span>
									{/* 摘要行：状态复用现有文案，时间/用量无数据时展示占位 */}
									<span className="ref-agent-session-agent-row-meta">
										<span className={`ref-agent-session-agent-row-status ref-agent-session-status--${agent.status}`}>
											{statusLabel(t, agent.status)}
										</span>
										{summary?.timeLabel ? (
											<span
												className="ref-agent-session-agent-row-time"
												title={
													summary.timeTitle
														? t('agent.session.updatedAtTitle', { time: summary.timeTitle })
														: undefined
												}
											>
												{summary.timeLabel}
											</span>
										) : (
											<span className="ref-agent-session-agent-row-time">
												{t('agent.session.rowTimeEmpty')}
											</span>
										)}
										{summary?.usageLabel ? (
											<span
												className="ref-agent-session-agent-row-usage"
												title={t('agent.session.usageTitle')}
											>
												{summary.usageLabel}
											</span>
										) : (
											<span className="ref-agent-session-agent-row-usage-empty">
												{t('agent.session.rowUsageEmpty')}
											</span>
										)}
									</span>
								</span>
								{agent.status === 'running' && agent.completionPercent !== undefined ? (
									<span className="ref-agent-session-agent-row-pct">
										{t('agent.session.progressLabel', { percent: agent.completionPercent })}
									</span>
								) : null}
							</button>
						);
					})}
				</div>
			) : null}

			<div className="ref-agent-session-transcript" ref={scrollViewportRef} onScroll={onTranscriptScroll}>
				{!threadId || !session || !selectedAgent || !hasSubAgentContent(selectedAgent) ? (
					<div className="ref-agent-session-empty">
						<div className="ref-agent-plan-status-main">
							<div className="ref-agent-plan-status-title">{t('agent.session.emptyTitle')}</div>
							<p className="ref-agent-plan-status-body">{t('agent.session.emptyBody')}</p>
						</div>
					</div>
				) : (
					<>
						{/* 终态结构化输出卡片：schema 字段渲染，无法解析时仍走下方纯文本回复 */}
						{!isWorking && selectedAgent.structuredResult !== undefined ? (
							<AgentStructuredResultCard
								result={selectedAgent.structuredResult}
								schemaMode={selectedAgent.schemaMode}
								schemaFallback={selectedAgent.schemaFallback}
							/>
						) : null}
						{/* 完整会话消息：user 气泡 + assistant 回复，与主对话同一渲染路径 */}
						{sessionMessages.map((message, index) =>
							message.role === 'user' ? (
								<div key={`u-${index}`} className="ref-msg-slot ref-msg-slot--user">
									<div className="ref-msg-user ref-agent-session-user-msg">{message.content}</div>
								</div>
							) : (
								<div key={`a-${index}`} className="ref-msg-slot ref-msg-slot--assistant">
									<div className="ref-msg-assistant-body">
										{/* info 子代理面板无吸顶需求：过程区与结果区一次渲染，避免重复解析 */}
										<ChatMarkdown {...markdownShared} content={message.content} />
									</div>
								</div>
							)
						)}
						{/* 运行中实时轨迹：过程区（思考/活动）与正文分两行渲染，与主对话同一套切分规则 */}
						{isWorking && (liveThinking || livePreflightContent) ? (
							<>
								<div className="ref-msg-slot ref-msg-slot--assistant ref-msg-slot--preflight">
									<div className="ref-msg-assistant-body">
										<ChatMarkdown
						threadId={threadId}
											{...markdownShared}
											content={livePreflightContent}
											showAgentWorking
											renderMode="preflight"
											liveThoughtMeta={{
												phase: livePreflightContent ? 'streaming' : 'thinking',
												elapsedSeconds: 0,
												streamingThinking: liveThinking,
												tokenUsage: usage,
											}}
										/>
									</div>
								</div>
								<div className="ref-msg-slot ref-msg-slot--assistant">
									<div className="ref-msg-assistant-body">
										<ChatMarkdown
						threadId={threadId}
											{...markdownShared}
											content={livePreflightContent}
											showAgentWorking
											typewriter
											renderMode="outcome"
											liveThoughtMeta={{
												phase: livePreflightContent ? 'streaming' : 'thinking',
												elapsedSeconds: 0,
												streamingThinking: liveThinking,
												tokenUsage: usage,
											}}
										/>
									</div>
								</div>
							</>
						) : null}
						{/* 终态兜底正文：无消息记录但存在存档时回放 */}
						{fallbackOutcomeContent ? (
							<div className="ref-msg-slot ref-msg-slot--assistant">
								<div className="ref-msg-assistant-body">
									<ChatMarkdown {...markdownShared} content={fallbackOutcomeContent} />
								</div>
							</div>
						) : null}
						{/* 空回复提示：非运行中且无任何助手内容时 */}
						{!isWorking && !hasRenderedAssistant && !fallbackOutcomeContent ? (
							<div className="ref-team-role-empty-state">{t('agent.session.emptyReply')}</div>
						) : null}
					</>
				)}
			</div>

			{onSendAgentInput && canInteract ? (
				<div className="ref-agent-session-input-row">
					<textarea
						className="ref-agent-session-input-textarea"
						value={draftText}
						placeholder={t('agent.session.messagePlaceholder')}
						rows={2}
						onChange={(e) => setDraftText(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === 'Enter' && !e.shiftKey) {
								e.preventDefault();
								void handleSend();
							}
						}}
					/>
					<div className="ref-agent-session-input-tools">
						<label className="ref-agent-session-input-interrupt">
							<input
								type="checkbox"
								checked={interrupt}
								onChange={(e) => setInterrupt(e.target.checked)}
							/>
							<span>{t('agent.session.interrupt')}</span>
						</label>
						<button
							type="button"
							className="ref-agent-session-send-btn"
							disabled={!draftText.trim() || busyAction !== ''}
							onClick={() => void handleSend()}
						>
							{t('common.send')}
						</button>
					</div>
				</div>
			) : null}
		</div>
	);
});
