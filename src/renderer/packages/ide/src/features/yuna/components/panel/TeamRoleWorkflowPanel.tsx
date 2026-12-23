import { memo, useEffect, useRef } from 'react';
import { ChatMarkdown } from './ChatMarkdown';
import { TeamRoleAvatar } from '../common/TeamRoleAvatar';
import { IconCloseSmall } from '../common/icons';
import type { TFunction } from '../../i18n';
import type { ChatMessage } from '../../types/threadTypes';
import type { TeamSessionState } from '../../hooks/teamSessionTypes';
import type { LiveAgentBlocksState } from '../../utils/liveAgentBlocks';
import type { TurnTokenUsage } from '../../types/ipcTypes';
import { buildTeamWorkflowItems, getTeamWorkflowItemById } from '../../utils/teamWorkflowItems';

type Props = {
	t: TFunction;
	session: TeamSessionState | null;
	selectedTaskId: string | null;
	onSelectTask: (taskId: string) => void;
	/** 关闭中央专家面板（editor-center 布局；恢复编辑区可操作） */
	onClose?: () => void;
	layout: 'agent-sidebar' | 'editor-center';
	isVisible?: boolean;
	workspaceRoot?: string | null;
	onOpenAgentFile?: (
		relPath: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: { diff?: string | null; allowReviewActions?: boolean }
	) => void;
	revertedPaths?: ReadonlySet<string>;
	revertedChangeKeys?: ReadonlySet<string>;
	allowAgentFileActions?: boolean;
};

function renderAssistantMessage(
	key: string,
	content: string,
	options?: {
		isWorking?: boolean;
		liveBlocks?: LiveAgentBlocksState | null;
		liveThoughtMeta?: {
			phase: 'thinking' | 'streaming' | 'done';
			elapsedSeconds: number;
			streamingThinking: string;
			tokenUsage?: TurnTokenUsage | null;
		} | null;
		workspaceRoot?: string | null;
		onOpenAgentFile?: Props['onOpenAgentFile'];
		revertedPaths?: ReadonlySet<string>;
		revertedChangeKeys?: ReadonlySet<string>;
		allowAgentFileActions?: boolean;
		typewriter?: boolean;
	}
) {
	return (
		<div key={key} className="ref-msg-slot ref-msg-slot--assistant ref-team-role-msg">
			<div className="ref-msg-assistant-body">
				<ChatMarkdown
					content={content}
					agentUi
					workspaceRoot={options?.workspaceRoot ?? null}
					onOpenAgentFile={options?.onOpenAgentFile}
					showAgentWorking={options?.isWorking ?? false}
					liveAgentBlocksState={options?.liveBlocks ?? null}
					liveThoughtMeta={options?.liveThoughtMeta ?? null}
					revertedPaths={options?.revertedPaths}
					revertedChangeKeys={options?.revertedChangeKeys}
					allowAgentFileActions={options?.allowAgentFileActions ?? false}
					typewriter={options?.typewriter ?? false}
				/>
			</div>
		</div>
	);
}

export const TeamRoleWorkflowPanel = memo(function TeamRoleWorkflowPanel({
	t,
	session,
	selectedTaskId,
	onSelectTask,
	onClose,
	layout,
	isVisible = true,
	workspaceRoot = null,
	onOpenAgentFile,
	revertedPaths,
	revertedChangeKeys,
	allowAgentFileActions = false,
}: Props) {
	// 计算工作流条目（session 为空时保持空值，空态渲染路径在下方统一处理）
	const workflowItems = session ? buildTeamWorkflowItems(session) : [];
	const item = session
		? getTeamWorkflowItemById(session, selectedTaskId ?? session.selectedTaskId) ?? workflowItems[0] ?? null
		: null;

	// 滚动定位 refs（须在提前返回前无条件声明，保证 hooks 顺序稳定）
	const scrollViewportRef = useRef<HTMLDivElement | null>(null);
	const shouldStickToBottomRef = useRef(true);
	const lastOpenStateRef = useRef(false);
	const lastItemIdRef = useRef<string | null>(null);
	const autoScrollFrameRef = useRef<number | null>(null);

	const workflow = item?.workflow;
	const isWorking = workflow?.awaitingReply ?? item?.status === 'in_progress';
	const savedMessages: ChatMessage[] =
		workflow?.messages.length
			? workflow.messages
			: item?.result
				? [{ role: 'assistant', content: item.result }]
				: [];
	const liveThoughtMeta =
		workflow?.awaitingReply || workflow?.streamingThinking
			? {
					phase: (workflow?.streaming?.trim() ? 'streaming' : 'thinking') as 'thinking' | 'streaming' | 'done',
					elapsedSeconds: 0,
					streamingThinking: workflow?.streamingThinking ?? '',
					tokenUsage: workflow?.lastTurnUsage ?? null,
				}
			: null;
	const itemId = item?.id ?? null;

	// 可见性 / 条目变化时自动滚动到底部（须在提前返回前无条件声明）
	useEffect(() => {
		const viewport = scrollViewportRef.current;
		if (!viewport || !isVisible || itemId === null) {
			lastOpenStateRef.current = isVisible;
			return;
		}

		const openedNow = !lastOpenStateRef.current && isVisible;
		const changedItem = lastItemIdRef.current !== itemId;
		const shouldForceBottom = openedNow || changedItem;

		if (shouldForceBottom || shouldStickToBottomRef.current) {
			shouldStickToBottomRef.current = true;
			if (autoScrollFrameRef.current !== null) {
				cancelAnimationFrame(autoScrollFrameRef.current);
			}
			autoScrollFrameRef.current = requestAnimationFrame(() => {
				viewport.scrollTop = viewport.scrollHeight;
				autoScrollFrameRef.current = null;
			});
		}

		lastOpenStateRef.current = isVisible;
		lastItemIdRef.current = itemId;

		return () => {
			if (autoScrollFrameRef.current !== null) {
				cancelAnimationFrame(autoScrollFrameRef.current);
				autoScrollFrameRef.current = null;
			}
		};
	}, [
		isVisible,
		itemId,
		savedMessages.length,
		item?.result,
		isWorking,
		workflow?.streaming,
		workflow?.streamingThinking,
		workflow?.lastUpdatedAt,
	]);

	if (!session) {
		return (
			<div className="ref-team-role-stream ref-team-role-stream--empty">
				<div className="ref-agent-plan-status-main">
					<div className="ref-agent-plan-status-title">{t('composer.mode.team')}</div>
					<p className="ref-agent-plan-status-body">{t('settings.team.empty')}</p>
				</div>
			</div>
		);
	}

	if (!item) {
		return (
			<div className="ref-team-role-stream ref-team-role-stream--empty">
				<div className="ref-agent-plan-status-main">
					<div className="ref-agent-plan-status-title">{t('composer.mode.team')}</div>
					<p className="ref-agent-plan-status-body">{t('app.selectFileToView')}</p>
				</div>
			</div>
		);
	}

	const onTranscriptScroll = () => {
		const viewport = scrollViewportRef.current;
		if (!viewport) {
			return;
		}
		const distanceFromBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
		shouldStickToBottomRef.current = distanceFromBottom <= 24;
	};

	const transcript = (
		<div
			className={`ref-team-role-stream ${layout === 'agent-sidebar' ? 'ref-team-role-stream--agent-sidebar' : 'ref-team-role-stream--editor-center'}`}
		>
			{savedMessages.map((message, index) =>
				renderAssistantMessage(`team-role-msg-${item.id}-${index}`, message.content, {
					workspaceRoot,
					onOpenAgentFile,
					revertedPaths,
					revertedChangeKeys,
					allowAgentFileActions,
				})
			)}
			{isWorking
				? renderAssistantMessage(`team-role-live-${item.id}`, workflow?.streaming ?? '', {
						isWorking: true,
						liveBlocks: workflow?.liveBlocks ?? null,
						liveThoughtMeta,
						workspaceRoot,
						onOpenAgentFile,
						revertedPaths,
						revertedChangeKeys,
						allowAgentFileActions: false,
						typewriter: true,
					})
				: null}
			{!savedMessages.length && !isWorking ? (
				<div className="ref-team-role-empty-state">
					{t('team.timeline.pendingTrace', { name: item.expertName })}
				</div>
			) : null}
		</div>
	);

	return (
		<section
			className={`ref-team-role-shell ${layout === 'agent-sidebar' ? 'ref-team-role-shell--agent-sidebar' : 'ref-team-role-shell--editor-center'}`}
		>
			<header className="ref-team-role-shell-head">
				{layout === 'editor-center' && onClose ? (
					<button
						type="button"
						className="ref-team-sidebar-close"
						onClick={onClose}
						aria-label={t('team.workflow.closePanel')}
						title={t('team.workflow.closePanel')}
					>
						<IconCloseSmall />
					</button>
				) : null}
				<div className="ref-team-role-shell-main">
					<div className="ref-team-role-shell-expert">
						<TeamRoleAvatar
							roleType={item.roleType}
							assignmentKey={item.expertAssignmentKey ?? item.expertId}
						/>
						<div className="ref-team-role-shell-title-stack">
							<div className="ref-team-role-shell-title-row">
								<span className="ref-team-role-shell-role">
									{t(`team.timeline.role.${item.roleKind}`)}
								</span>
								<strong className="ref-team-role-shell-name">{item.expertName}</strong>
							</div>
							<p className="ref-team-role-shell-task">{item.description}</p>
						</div>
					</div>
					<div className="ref-team-role-shell-meta">
						<span className={`ref-team-expert-status ref-team-expert-status--${item.status}`}>
							{item.status === 'in_progress' ? <span className="ref-team-pulse" /> : null}
							{t(`team.timeline.status.${item.status}`)}
						</span>
					</div>
				</div>

				{layout === 'editor-center' && workflowItems.length > 1 ? (
					<div className="ref-team-role-panel-switcher">
						{workflowItems.map((entry) => (
							<button
								key={entry.id}
								type="button"
								className={`ref-team-role-switch ${entry.id === item.id ? 'is-active' : ''}`}
								onClick={() => onSelectTask(entry.id)}
							>
								{entry.expertName}
							</button>
						))}
					</div>
				) : null}
			</header>

			<div className="ref-team-role-shell-body" ref={scrollViewportRef} onScroll={onTranscriptScroll}>
				{transcript}
			</div>
		</section>
	);
});
