import { memo, type RefObject } from 'react';
import { IconPencil, IconPin, IconTrash } from '../common/icons';
import { normWorkspaceRootKey } from '../../utils/workspaceRootKey';
import type { TFunction } from '../../i18n';
import type { ThreadInfo } from '../../types/threadTypes';
import { threadRowTitle } from './threadRowUi';
import { AcpThreadPendingMark } from './AcpThreadPendingMark';
import { ThreadRowBadges } from './ThreadRowBadges';
import { ThreadSearchSnippet } from './ThreadSearchSnippet';
import { buildThreadRowSearchPreview } from '../../utils/threadSearchPreview';

function formatRelativeTime(t: TFunction, timestamp: number): string {
	const now = Date.now();
	const diffMs = now - timestamp;
	const diffSec = Math.floor(diffMs / 1000);
	const diffMin = Math.floor(diffSec / 60);
	const diffHour = Math.floor(diffMin / 60);
	const diffDay = Math.floor(diffHour / 24);

	if (diffSec < 60) return t('time.justNow');
	if (diffMin < 60) return t('time.minutesAgo', { count: diffMin });
	if (diffHour < 24) return t('time.hoursAgo', { count: diffHour });
	if (diffDay < 30) return t('time.daysAgo', { count: diffDay });
	if (diffDay < 365) return t('time.monthsAgo', { count: Math.floor(diffDay / 30) });
	return t('time.yearsAgo', { count: Math.floor(diffDay / 365) });
}

export type AgentSidebarThreadItemProps = {
	th: ThreadInfo;
	threadListWorkspace?: string | null;
	workspace: string | null;
	currentId: string | null;
	hasUnreadAgentReply?: boolean;
	/** Front-end 当前正在流式回复的线程 id；用于无延迟显示「正在回复」状态 */
	streamingThreadId?: string | null;
	/** 当前会话是否仍在等模型：暂停/结束后为 false，用于盖过尚未刷新的 `th.isAwaitingReply` */
	awaitingReply?: boolean;
	editingThreadId: string | null;
	editingThreadTitleDraft: string;
	setEditingThreadTitleDraft: (v: string) => void;
	threadTitleDraftRef: { current: string };
	threadTitleInputRef: RefObject<HTMLInputElement | null>;
	commitThreadTitleEdit: () => Promise<void>;
	cancelThreadTitleEdit: () => void;
	beginThreadTitleEdit: (t: ThreadInfo, threadListWorkspace?: string | null) => void;
	onSelectThread: (id: string, threadListWorkspace?: string | null) => Promise<void>;
	confirmDeleteId: string | null;
	onDeleteThread: (
		e: React.MouseEvent,
		id: string,
		threadWorkspaceRoot?: string | null
	) => Promise<void>;
	onToggleThreadPin: (
		e: React.MouseEvent,
		thread: ThreadInfo,
		threadWorkspaceRoot?: string | null
	) => Promise<void>;
	t: TFunction;
	/** fork 来源父会话标题（Fork 徽标 title 数据源；非 fork 会话不传） */
	forkParentTitle?: string;
	/** 当前历史搜索词（空串或未传时保持原有单行渲染） */
	searchQuery?: string;
};

function AgentSidebarThreadItemImpl(props: AgentSidebarThreadItemProps) {
	const {
		th,
		threadListWorkspace,
		workspace,
		currentId,
		hasUnreadAgentReply = false,
		streamingThreadId = null,
		awaitingReply = true,
		editingThreadId,
		editingThreadTitleDraft,
		setEditingThreadTitleDraft,
		threadTitleDraftRef,
		threadTitleInputRef,
		commitThreadTitleEdit,
		cancelThreadTitleEdit,
		beginThreadTitleEdit,
		onSelectThread,
		confirmDeleteId,
		onDeleteThread,
		onToggleThreadPin,
		t,
		forkParentTitle,
		searchQuery,
	} = props;

	const owningWs = threadListWorkspace ?? workspace;
	const isActive =
		th.id === currentId &&
		(!workspace || !owningWs || normWorkspaceRootKey(owningWs) === normWorkspaceRootKey(workspace));
	// info 当前搜索词（空串表示未搜索，保持原有单行渲染）
	const query = searchQuery?.trim() ?? '';
	// info 搜索片段预览：正文命中优先，无片段时回退首条摘要/标题，空结果不渲染
	const searchPreview = buildThreadRowSearchPreview(query, th);
	// 本地正在流式回复 → 立即显示「正在回复」，无需等待主进程列表刷新；
	// 主进程列表也会同步置位 isAwaitingReply，作为兜底（例如刷新慢于本地状态）。
	// 用户已暂停时本地 awaitingReply 先置 false，摘要仍可能短暂为「末条 user」— 当前激活行勿再显示工作中。
	const isStreamingThisThread = streamingThreadId === th.id;
	const serverAwaiting = Boolean(th.isAwaitingReply);
	const staleServerAwaiting = isActive && !awaitingReply;
	const isWorking = isStreamingThisThread || (serverAwaiting && !staleServerAwaiting);
	const showUnread = hasUnreadAgentReply && !isActive && !isWorking;

	// info 标题行：标题 + 徽标 + 待处理标记；搜索态嵌入纵向容器，非搜索态保持原横向布局
	const titleLine = (
		<>
			<span className="ref-agent-thread-row-title">{threadRowTitle(t, th)}</span>
			<ThreadRowBadges
				isCurrent={isActive}
				isFork={Boolean(th.forkedFromThreadId)}
				forkParentTitle={forkParentTitle}
				turnStatus={th.turnStatus}
				pinned={Boolean(th.pinned)}
			/>
			<AcpThreadPendingMark threadId={th.id} />
		</>
	);

	return (
		<div
			className={`ref-agent-thread-item ${isActive ? 'is-active' : ''} ${
				isWorking ? 'is-awaiting-reply' : ''
			} ${showUnread ? 'has-unread-reply' : ''} ${
				editingThreadId === th.id ? 'is-editing-title' : ''
			}`}
		>
			{editingThreadId === th.id ? (
				<input
					ref={threadTitleInputRef}
					type="text"
					className="ref-agent-thread-title-input"
					value={editingThreadTitleDraft}
					aria-label={t('common.threadTitle')}
					onChange={(e) => {
						const v = e.target.value;
						setEditingThreadTitleDraft(v);
						threadTitleDraftRef.current = v;
					}}
					onClick={(e) => e.stopPropagation()}
					onKeyDown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							void commitThreadTitleEdit();
						}
						if (e.key === 'Escape') {
							e.preventDefault();
							cancelThreadTitleEdit();
						}
					}}
					onBlur={() => void commitThreadTitleEdit()}
				/>
			) : (
				<button
					type="button"
					className="ref-agent-thread-row"
					onClick={() => void onSelectThread(th.id, threadListWorkspace)}
					onDoubleClick={(e) => {
						e.preventDefault();
						beginThreadTitleEdit(th, threadListWorkspace);
					}}
				>
					{searchPreview ? (
						<span className="ref-agent-thread-row-main">
							<span className="ref-agent-thread-row-title-line">{titleLine}</span>
							<ThreadSearchSnippet
								preview={searchPreview}
								className="ref-agent-thread-search-snippet"
								t={t}
							/>
						</span>
					) : (
						titleLine
					)}
					{isWorking ? (
						<span className="ref-agent-thread-status ref-agent-thread-status--working" aria-label="Agent 正在回复">
							<span aria-hidden />
							<span aria-hidden />
							<span aria-hidden />
						</span>
					) : showUnread ? (
						<span className="ref-agent-thread-status ref-agent-thread-status--unread" aria-label="有未读回复" />
					) : null}
					<span className="ref-agent-thread-row-time">
						{formatRelativeTime(t, th.updatedAt)}
					</span>
				</button>
			)}
			<div className="ref-agent-thread-row-actions">
				<button
					type="button"
					className={`ref-agent-thread-action ${th.pinned ? 'is-pinned' : ''}`}
					title={th.pinned ? t('common.unpin') : t('common.pin')}
					aria-label={th.pinned ? t('common.unpinThread') : t('common.pinThread')}
					onMouseDown={(e) => e.preventDefault()}
					onClick={(e) => void onToggleThreadPin(e, th, threadListWorkspace)}
				>
					<IconPin className="ref-agent-thread-action-svg" />
				</button>
				<button
					type="button"
					className="ref-agent-thread-action"
					title={t('common.rename')}
					aria-label={t('common.renameThread')}
					onMouseDown={(e) => e.preventDefault()}
					onClick={(e) => {
						e.stopPropagation();
						beginThreadTitleEdit(th, threadListWorkspace);
					}}
				>
					<IconPencil className="ref-agent-thread-action-svg" />
				</button>
				<button
					type="button"
					className={`ref-agent-thread-action ${
						confirmDeleteId === th.id ? 'ref-agent-thread-action--confirm' : ''
					}`}
					title={confirmDeleteId === th.id ? t('common.confirmDelete') : t('common.delete')}
					aria-label={confirmDeleteId === th.id ? t('common.confirmDelete') : t('common.deleteThread')}
					onMouseDown={(e) => e.preventDefault()}
					onClick={(e) => void onDeleteThread(e, th.id, threadListWorkspace)}
				>
					{confirmDeleteId === th.id ? (
						<span className="ref-agent-thread-action-confirm-label">{t('common.confirm')}</span>
					) : (
						<IconTrash className="ref-agent-thread-action-svg" />
					)}
				</button>
			</div>
		</div>
	);
}

export const AgentSidebarThreadItem = memo(AgentSidebarThreadItemImpl);
