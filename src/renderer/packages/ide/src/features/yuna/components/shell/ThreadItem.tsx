import { memo, type RefObject } from 'react';
import { IconArchive, IconArchiveRestore, IconCheckCircle, IconPencil, IconPin } from '../../../../../../agent-chat/src/components/common/icons';
import { normWorkspaceRootKey } from '../../../../../../agent-chat/src/utils/workspaceRootKey';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import type { ThreadInfo } from '../../../../../../agent-chat/src/types/threadTypes';
import { formatThreadRowSubtitle, threadRowTitle } from '../../../../../../agent-chat/src/components/shell/threadRowUi';
import { AcpThreadPendingMark } from '../../../../../../agent-chat/src/components/shell/AcpThreadPendingMark';
import { ThreadRowBadges } from '../../../../../../agent-chat/src/components/shell/ThreadRowBadges';
import { ThreadSearchSnippet } from '../../../../../../agent-chat/src/components/shell/ThreadSearchSnippet';
import { buildThreadRowSearchPreview } from '../../../../../../agent-chat/src/utils/threadSearchPreview';

export type ThreadItemProps = {
	th: ThreadInfo;
	threadListWorkspace?: string | null;
	workspace: string | null;
	currentId: string | null;
	editingThreadId: string | null;
	editingThreadTitleDraft: string;
	setEditingThreadTitleDraft: (v: string) => void;
	threadTitleDraftRef: { current: string };
	threadTitleInputRef: RefObject<HTMLInputElement | null>;
	commitThreadTitleEdit: () => Promise<void>;
	cancelThreadTitleEdit: () => void;
	beginThreadTitleEdit: (t: ThreadInfo, threadListWorkspace?: string | null) => void;
	onSelectThread: (id: string, threadListWorkspace?: string | null) => Promise<void>;
	/** 会话是否已归档：归档行置灰、隐藏置顶入口，但保留重命名与恢复。 */
	archived?: boolean;
	/** 当前会话的归档操作是否进行中。 */
	archiveBusy?: boolean;
	/** 归档或取消归档会话，由宿主统一管理进行中与活动确认。 */
	onToggleArchiveThread?: (
		e: React.MouseEvent,
		thread: ThreadInfo,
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
	/** 当前历史搜索词（空串或未传时保持原有副标题渲染） */
	searchQuery?: string;
};

/**
 * 单条线程行：
 *  - 不在编辑标题时显示带 lead 图标 + 标题 + 副标题 + 文件/Token 统计的按钮；
 *  - 编辑标题时切换为受控 input（Enter 提交、Esc 取消、blur 提交）；
 *  - 右侧 actions：置顶 + 重命名 + 归档/取消归档（归档进行中禁用并显示转圈）。
 *
 * 行为与原 App.tsx 内的 `renderThreadItem` 完全一致；提为独立组件后调用方
 * 在 `useAgentLeftSidebarProps` 入口处通过箭头函数桥接。
 */
function ThreadItemImpl(props: ThreadItemProps) {
	const {
		th,
		threadListWorkspace,
		workspace,
		currentId,
		editingThreadId,
		editingThreadTitleDraft,
		setEditingThreadTitleDraft,
		threadTitleDraftRef,
		threadTitleInputRef,
		commitThreadTitleEdit,
		cancelThreadTitleEdit,
		beginThreadTitleEdit,
		onSelectThread,
		archived = false,
		archiveBusy = false,
		onToggleArchiveThread,
		onToggleThreadPin,
		t,
		forkParentTitle,
		searchQuery,
	} = props;

	const owningWs = threadListWorkspace ?? workspace;
	const isActive =
		th.id === currentId &&
		(!workspace || !owningWs || normWorkspaceRootKey(owningWs) === normWorkspaceRootKey(workspace));
	// info 当前搜索词（空串表示未搜索，保持原有副标题渲染）
	const query = searchQuery?.trim() ?? '';
	// info 搜索片段预览：正文命中优先，无片段时回退首条摘要/标题，空结果不渲染
	const searchPreview = buildThreadRowSearchPreview(query, th);

	return (
		<div
			className={`ref-thread-item ${isActive ? 'is-active' : ''} ${
				editingThreadId === th.id ? 'is-editing-title' : ''
			} ${archived ? 'is-archived' : ''}`}
		>
			{editingThreadId === th.id ? (
				<input
					ref={threadTitleInputRef}
					type="text"
					className="ref-thread-title-input"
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
					className="ref-thread-row ref-thread-row--rich"
					onClick={() => void onSelectThread(th.id, threadListWorkspace)}
					onDoubleClick={(e) => {
						e.preventDefault();
						beginThreadTitleEdit(th, threadListWorkspace);
					}}
				>
					<span className="ref-thread-row-lead" aria-hidden>
						{th.isAwaitingReply ? (
							<IconPencil className="ref-thread-row-lead-svg" />
						) : (
							<IconCheckCircle className="ref-thread-row-lead-svg" />
						)}
					</span>
					<span className="ref-thread-row-stack">
						<span className="ref-thread-row-title-row">
							<span className="ref-thread-row-title">{threadRowTitle(t, th)}</span>
							<ThreadRowBadges
								isCurrent={isActive}
								isFork={Boolean(th.forkedFromThreadId)}
								forkParentTitle={forkParentTitle}
								turnStatus={th.turnStatus}
								pinned={Boolean(th.pinned)}
							/>
							<AcpThreadPendingMark threadId={th.id} />
						</span>
						{query ? (
							searchPreview ? (
								<ThreadSearchSnippet
									preview={searchPreview}
									className="ref-thread-search-snippet"
									t={t}
								/>
							) : null
						) : (
							<span className={`ref-thread-row-meta ${isActive ? 'is-active-meta' : ''}`}>
								{formatThreadRowSubtitle(t, th, isActive)}
							</span>
						)}
						{(th.fileStateCount && th.fileStateCount > 0) || th.tokenUsage ? (
							<span className="ref-thread-row-stats">
								{th.fileStateCount && th.fileStateCount > 0 ? (
									<span
										className="ref-thread-stat ref-thread-stat--files"
										title={t('agent.files.count', { count: th.fileStateCount })}
									>
										<svg
											width="10"
											height="10"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											strokeWidth="2"
											strokeLinecap="round"
											strokeLinejoin="round"
											aria-hidden
										>
											<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
											<polyline points="14 2 14 8 20 8" />
										</svg>
										{th.fileStateCount}
									</span>
								) : null}
								{th.tokenUsage ? (
									<span
										className="ref-thread-stat ref-thread-stat--tokens"
										title={t('usage.totalTokens', {
											input: th.tokenUsage.totalInput.toLocaleString(),
											output: th.tokenUsage.totalOutput.toLocaleString(),
										})}
									>
										{t('usage.tokensShort', {
											input:
												th.tokenUsage.totalInput > 999
													? `${Math.round(th.tokenUsage.totalInput / 1000)}k`
													: String(th.tokenUsage.totalInput),
											output:
												th.tokenUsage.totalOutput > 999
													? `${Math.round(th.tokenUsage.totalOutput / 1000)}k`
													: String(th.tokenUsage.totalOutput),
										})}
									</span>
								) : null}
							</span>
						) : null}
					</span>
				</button>
			)}
			<div className="ref-thread-row-actions">
				{!archived ? (
					<button
						type="button"
						className={`ref-thread-action ${th.pinned ? 'is-pinned' : ''}`}
						title={th.pinned ? t('common.unpin') : t('common.pin')}
						aria-label={th.pinned ? t('common.unpinThread') : t('common.pinThread')}
						onMouseDown={(e) => e.preventDefault()}
						onClick={(e) => void onToggleThreadPin(e, th, threadListWorkspace)}
					>
						<IconPin className="ref-thread-action-svg" />
					</button>
				) : null}
				<button
					type="button"
					className="ref-thread-action"
					title={t('common.rename')}
					aria-label={t('common.renameThread')}
					onMouseDown={(e) => e.preventDefault()}
					onClick={(e) => {
						e.stopPropagation();
						beginThreadTitleEdit(th, threadListWorkspace);
					}}
				>
					<IconPencil className="ref-thread-action-svg" />
				</button>
				{onToggleArchiveThread ? (
					<button
						type="button"
						className="ref-thread-action"
						title={archived ? t('sessionArchive.actions.unarchive') : t('sessionArchive.actions.archive')}
						aria-label={
							archived ? t('sessionArchive.actions.unarchive') : t('sessionArchive.actions.archive')
						}
						disabled={archiveBusy}
						aria-busy={archiveBusy}
						onMouseDown={(e) => e.preventDefault()}
						onClick={(e) => void onToggleArchiveThread(e, th, threadListWorkspace)}
					>
						{archiveBusy ? (
							<span className="ref-session-archive-spinner" aria-hidden />
						) : archived ? (
							<IconArchiveRestore className="ref-thread-action-svg" />
						) : (
							<IconArchive className="ref-thread-action-svg" />
						)}
					</button>
				) : null}
			</div>
		</div>
	);
}

export const ThreadItem = memo(ThreadItemImpl);
