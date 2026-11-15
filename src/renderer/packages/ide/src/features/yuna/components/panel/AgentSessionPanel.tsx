import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { AgentLifecycleStatus, AgentSessionSnapshotAgent } from '../../types/agentSessionTypes';
import type { TFunction } from '../../i18n';
import { ChatMarkdown } from './ChatMarkdown';
import { AgentReadOnlyBadge } from './AgentReadOnlyBadge';
import { AgentStructuredResultCard } from './AgentStructuredResultCard';
import { IconArchive, IconCheckCircle, IconCloseSmall, IconPause, IconStop, IconSync } from '../common/icons';
import type { AgentSessionState } from '../../hooks/useAgentSession';
import type { TurnTokenUsage } from '../../types/ipcTypes';
import { assistantMessageUsesAgentToolProtocol } from '../../utils/agentChatSegments';
import { parseAgentAssistantPayload, parseAgentAssistantPayloadRepaired } from '../../utils/agentStructuredMessage';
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

/** 子任务行状态 lead 图标（对话列表风格） */
function agentStatusIcon(status: AgentLifecycleStatus) {
	switch (status) {
		case 'running':
			return <IconSync className="ref-agent-session-agent-row-lead-svg is-spin" />;
		case 'waiting_input':
			return <IconPause className="ref-agent-session-agent-row-lead-svg" />;
		case 'completed':
			return <IconCheckCircle className="ref-agent-session-agent-row-lead-svg" />;
		case 'failed':
			return <IconCloseSmall className="ref-agent-session-agent-row-lead-svg" />;
		case 'stopped':
			return <IconStop className="ref-agent-session-agent-row-lead-svg" />;
		case 'closed':
			return <IconArchive className="ref-agent-session-agent-row-lead-svg" />;
		default:
			return <IconCheckCircle className="ref-agent-session-agent-row-lead-svg" />;
	}
}

/** 运行耗时文案（秒/分/时；用于子任务行元信息） */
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

function latestAgent(session: AgentSessionState | null): AgentSessionSnapshotAgent | null {
	const selected = session?.selectedAgentId ? session.agentsById[session.selectedAgentId] : null;
	if (selected) {
		return selected;
	}
	return Object.values(session?.agentsById ?? {}).sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
}

function hasHistoricalPreflightContent(content: string): boolean {
	const trimmed = content.trim();
	if (!trimmed) {
		return false;
	}
	// info 严格 ?? 修复两级解析：脏包络同样识别出工具段（防历史回放少渲染 preflight）
	const payload =
		parseAgentAssistantPayload(trimmed) ?? parseAgentAssistantPayloadRepaired(trimmed);
	if (payload) {
		return payload.parts.some((part) => part.type === 'tool');
	}
	return (
		trimmed.includes('<tool_call tool="') ||
		trimmed.includes('<tool_result tool="') ||
		trimmed.includes('<plan>') ||
		trimmed.includes('<todo>')
	);
}

function renderModeForAssistantContent(content: string): 'all' | 'outcome' {
	return assistantMessageUsesAgentToolProtocol(content) ? 'outcome' : 'all';
}

function renderAgentReply(
	key: string,
	content: string,
	options: {
		workspaceRoot?: string | null;
		onOpenAgentFile?: Props['onOpenAgentFile'];
		revertedPaths?: ReadonlySet<string>;
		revertedChangeKeys?: ReadonlySet<string>;
		isWorking?: boolean;
		liveThinking?: string;
		lastUsage?: TurnTokenUsage | null;
		typewriter?: boolean;
		renderMode?: 'all' | 'preflight' | 'outcome';
		preserveLivePreflight?: boolean;
	}
) {
	const liveThoughtMeta =
		options.isWorking || options.liveThinking
			? {
					phase: (content.trim() ? 'streaming' : 'thinking') as 'thinking' | 'streaming' | 'done',
					elapsedSeconds: 0,
					streamingThinking: options.liveThinking ?? '',
					tokenUsage: options.lastUsage ?? null,
				}
			: null;
	return (
		<div
			key={key}
			className={`ref-msg-slot ref-msg-slot--assistant ref-agent-session-reply-msg${
				options.renderMode === 'preflight' ? ' ref-agent-session-preflight-msg' : ''
			}`}
		>
			<div className="ref-msg-assistant-body">
				<ChatMarkdown
					content={content}
					agentUi
					workspaceRoot={options.workspaceRoot ?? null}
					onOpenAgentFile={options.onOpenAgentFile}
					showAgentWorking={options.isWorking ?? false}
					liveThoughtMeta={liveThoughtMeta}
					revertedPaths={options.revertedPaths}
					revertedChangeKeys={options.revertedChangeKeys}
					allowAgentFileActions
					typewriter={options.typewriter ?? false}
					renderMode={options.renderMode ?? 'all'}
					preserveLivePreflight={options.preserveLivePreflight ?? false}
				/>
			</div>
		</div>
	);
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
	// info 子任务导航 chips：多个子任务时顶部可快速切换（数据源与卡片投影同源，过滤宿主条目）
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
	const assistantMessages = useMemo(() => {
		if (!selectedAgent) {
			return [];
		}
		let lastUserIndex = -1;
		for (let i = selectedAgent.messages.length - 1; i >= 0; i--) {
			if (selectedAgent.messages[i]?.role === 'user') {
				lastUserIndex = i;
				break;
			}
		}
		return selectedAgent.messages
			.slice(Math.max(0, lastUserIndex + 1))
			.filter((message) => message.role === 'assistant');
	}, [selectedAgent]);
	const liveThinking = selectedAgent?.liveThinking?.trim() ?? '';
	const liveOutput = selectedAgent?.liveOutput?.trim() ?? '';
	const liveAssistantContent = selectedAgent?.liveAssistantContent?.trim() ?? '';
	const lastAssistantFullContent = selectedAgent?.lastAssistantFullContent?.trim() ?? '';
	const isWorking = selectedAgent?.status === 'running' || selectedAgent?.status === 'waiting_input';
	const latestAssistantProtocolContent = useMemo(() => {
		for (let i = assistantMessages.length - 1; i >= 0; i--) {
			const content = assistantMessages[i]?.content ?? '';
			if (hasHistoricalPreflightContent(content)) {
				return content.trim();
			}
		}
		return '';
	}, [assistantMessages]);
	const historicalPreflightContent = hasHistoricalPreflightContent(lastAssistantFullContent)
		? lastAssistantFullContent
		: latestAssistantProtocolContent;
	const livePreflightContent = liveAssistantContent || liveOutput;
	// info 后台子任务流可能在主轮 completed 后仍持续输出（TaskCreate 异步收尾），
	// info 此时按 live 透传窗口渲染 liveOutput，不受主 agent 终态限制
	const hasLiveSubAgentStream = Boolean(liveOutput);
	const preflightContent =
		isWorking || hasLiveSubAgentStream ? livePreflightContent : historicalPreflightContent;
	const shouldRenderPreflight =
		Boolean(liveThinking) ||
		((isWorking || hasLiveSubAgentStream) && Boolean(preflightContent)) ||
		hasHistoricalPreflightContent(preflightContent);
	const fallbackOutcomeContent =
		!isWorking && assistantMessages.length === 0 && lastAssistantFullContent
			? lastAssistantFullContent
			: '';
	const scrollViewportRef = useRef<HTMLDivElement | null>(null);
	const shouldStickToBottomRef = useRef(true);
	const lastAgentIdRef = useRef<string | null>(null);
	const autoScrollFrameRef = useRef<number | null>(null);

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
	}, [assistantMessages.length, isWorking, liveAssistantContent, liveOutput, liveThinking, selectedAgent]);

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
	const canInteract = Boolean(selectedAgent && threadId);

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

	return (
		<div className="ref-agent-session-shell ref-agent-session-shell--single">
			<button
				type="button"
				className="ref-team-sidebar-close"
				onClick={onClose}
				aria-label={t('common.close')}
				title={t('common.close')}
			>
				<IconCloseSmall />
			</button>
			{// info 宿主条目（主循环会话）无子任务内容时按空态展示（对齐 Async：主循环不产生子 Agent，
			// info 侧栏应显示「启动后台 Agent…」引导而非空白详情）
			!threadId || !session || !selectedAgent || !hasSubAgentContent(selectedAgent) ? (
				<div className="ref-team-sidebar-empty">
					<div className="ref-agent-plan-status-main">
						<div className="ref-agent-plan-status-title">{t('agent.session.emptyTitle')}</div>
						<p className="ref-agent-plan-status-body">{t('agent.session.emptyBody')}</p>
					</div>
				</div>
			) : (
				<section className="ref-agent-session-single-detail">
					{navAgents.length > 1 ? (
						<div
							className="ref-agent-session-agent-list"
							role="listbox"
							aria-label={t('agent.session.kicker')}
						>
							{navAgents.map((agent) => {
								const rowSelected = agent.id === selectedAgent.id;
								const elapsed = formatElapsedMs((agent.updatedAt ?? agent.startedAt) - agent.startedAt);
								const canPick = Boolean(onSelectAgent);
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
										<span className="ref-agent-session-agent-row-stack">
											<span className="ref-agent-session-agent-row-title">{agent.title}</span>
											<span className="ref-agent-session-agent-row-meta">
												<span
													className={`ref-agent-session-status ref-agent-session-status--${agent.status}`}
												>
													{statusLabel(t, agent.status)}
												</span>
												{agent.readOnly ? (
													<AgentReadOnlyBadge label={t('agent.session.readOnly')} />
												) : null}
												{agent.status === 'running' && agent.completionPercent !== undefined ? (
													<span className="ref-agent-session-agent-row-pct">
														{t('agent.session.progressLabel', { percent: agent.completionPercent })}
													</span>
												) : null}
												{elapsed ? (
													<span className="ref-agent-session-agent-row-elapsed">{elapsed}</span>
												) : null}
												{agent.usage ? (
													<span
														className="ref-agent-session-agent-row-usage"
														title={t('agent.session.usageTitle')}
													>
														{t('agent.session.usageLabel', {
															input: agent.usage.inputTokens,
															output: agent.usage.outputTokens,
														})}
													</span>
												) : null}
											</span>
										</span>
									</button>
								);
							})}
						</div>
					) : null}
					<header className="ref-agent-session-single-head">
					<div className="ref-agent-session-single-title-stack">
						<span className="ref-agent-session-kicker">{t('agent.session.kicker')}</span>
						<strong className="ref-agent-session-single-title" title={selectedAgent.title}>{selectedAgent.title}</strong>
						<span className={`ref-agent-session-status ref-agent-session-status--${selectedAgent.status}`}>
							{statusLabel(t, selectedAgent.status)}
						</span>
						{selectedAgent.readOnly ? (
							<AgentReadOnlyBadge label={t('agent.session.readOnly')} />
						) : null}
						{selectedAgent.usage ? (
							<span className="ref-agent-session-usage" title={t('agent.session.usageTitle')}>
								{t('agent.session.usageLabel', {
									input: selectedAgent.usage.inputTokens,
									output: selectedAgent.usage.outputTokens,
								})}
							</span>
						) : null}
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
					</div>
					{canInteract ? (
							<div className="ref-agent-session-actions">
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
							</div>
						) : null}
					</header>
					<div
						className="ref-agent-session-single-body"
						ref={scrollViewportRef}
						onScroll={onTranscriptScroll}
					>
						<div className="ref-agent-session-reply-stream">
							{/* info 终态结构化输出卡片：schema 字段渲染，无法解析时仍走下方纯文本回复 */}
							{!isWorking && selectedAgent?.structuredResult !== undefined ? (
								<AgentStructuredResultCard
									result={selectedAgent.structuredResult}
									schemaMode={selectedAgent.schemaMode}
									schemaFallback={selectedAgent.schemaFallback}
								/>
							) : null}
							{shouldRenderPreflight
								? renderAgentReply(`agent-preflight-${selectedAgent.id}`, preflightContent, {
										workspaceRoot,
										onOpenAgentFile,
										revertedPaths,
										revertedChangeKeys,
										isWorking,
										liveThinking,
										lastUsage: null,
										typewriter: isWorking,
										renderMode: 'preflight',
										// info 后台子任务流存活时保持 live 透传切分，避免主轮结束后
										// info liveOutput 被切分函数清出 preflight 导致抽屉内容消失
										preserveLivePreflight: isWorking || hasLiveSubAgentStream,
									})
								: null}
							{assistantMessages.map((message, index) =>
								renderAgentReply(`agent-reply-${selectedAgent.id}-${index}`, message.content, {
									workspaceRoot,
									onOpenAgentFile,
									revertedPaths,
									revertedChangeKeys,
									renderMode: renderModeForAssistantContent(message.content),
								})
							)}
							{fallbackOutcomeContent
								? renderAgentReply(`agent-outcome-${selectedAgent.id}`, fallbackOutcomeContent, {
										workspaceRoot,
										onOpenAgentFile,
										revertedPaths,
										revertedChangeKeys,
										renderMode: renderModeForAssistantContent(fallbackOutcomeContent),
									})
								: null}
							{assistantMessages.length === 0 &&
							!fallbackOutcomeContent &&
							!shouldRenderPreflight &&
							!isWorking &&
							!liveThinking &&
							!liveOutput ? (
								<div className="ref-team-role-empty-state">{t('agent.session.emptyReply')}</div>
							) : null}
						</div>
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
				</section>
			)}
		</div>
	);
});
