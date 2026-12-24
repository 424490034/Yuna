/**
 * 编辑器历史会话下拉内容：搜索、日期分段、水位线按钮与归档空态。
 */

import { useMemo } from 'react';
import type { ReactNode } from 'react';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import type { ThreadInfo } from '../../../../../../agent-chat/src/types/threadTypes';
import { useSessionArchiveUi } from '../../contexts/SessionArchiveUiContext';
import { useSessionListWatermarks } from '../../hooks/useSessionListWatermarks';
import { IconSearch } from '../../../../../../agent-chat/src/components/common/icons';
import { SessionOverflowButton } from '../sessionArchive/SessionOverflowButton';

/** 历史下拉内容属性。 */
interface Props {
	/** 翻译函数。 */
	readonly t: TFunction;
	/** 搜索词。 */
	readonly threadSearch: string;
	/** 搜索词写入。 */
	readonly onThreadSearchChange: (value: string) => void;
	/** 今日会话。 */
	readonly todayThreads: ThreadInfo[];
	/** 更早会话。 */
	readonly earlierThreads: ThreadInfo[];
	/** 渲染单条会话行。 */
	readonly renderThreadItem: (th: ThreadInfo) => ReactNode;
}

/**
 * 渲染历史会话下拉内容，并持有本次下拉生命周期的水位线状态。
 * @param props 搜索与分段会话
 * @returns 历史内容
 */
export function EditorChatHistoryBody({
	t,
	threadSearch,
	onThreadSearchChange,
	todayThreads,
	earlierThreads,
	renderThreadItem,
}: Props) {
	const archiveUi = useSessionArchiveUi();
	/** 今日与更早的合并序列；今天在前以匹配现有显示顺序。 */
	const allSessions = useMemo(
		() => [...todayThreads, ...earlierThreads],
		[todayThreads, earlierThreads],
	);
	const watermarks = useSessionListWatermarks({
		groups: [{ key: 'editor-history', sessions: allSessions, collapsed: false }],
		currentId: archiveUi?.currentId ?? null,
		attentionIds: archiveUi?.attentionIds ?? EMPTY_ATTENTION_IDS,
		disabled: archiveUi?.searchActive === true,
	});
	const visible = watermarks.visibleFor('editor-history');
	/** 当前可见行里属于“今天”的 id 集合。 */
	const todayIds = useMemo(
		() => new Set(todayThreads.map((thread) => thread.id)),
		[todayThreads],
	);
	const visibleToday = useMemo(
		() => visible.filter((thread) => todayIds.has(thread.id)),
		[todayIds, visible],
	);
	const visibleEarlier = useMemo(
		() => visible.filter((thread) => !todayIds.has(thread.id)),
		[todayIds, visible],
	);
	const archivedEmpty = archiveUi?.archiveFilter === 'only'
		&& visibleToday.length === 0 && visibleEarlier.length === 0;

	return (
		<>
			<label className="ref-editor-chat-history-search">
				<IconSearch className="ref-editor-chat-history-search-ico" aria-hidden />
				<input
					type="search"
					className="ref-editor-chat-history-input"
					placeholder={t('app.editorChatSearchThreads')}
					value={threadSearch}
					onChange={(event) => onThreadSearchChange(event.target.value)}
					aria-label={t('app.editorChatSearchThreads')}
				/>
			</label>
			{archivedEmpty ? (
				<div className="ref-editor-chat-history-empty" role="status">
					<span>{t('sessionArchive.empty.noneArchived')}</span>
					<button
						type="button"
						className="ref-editor-chat-history-empty-action"
						onClick={() => archiveUi?.setArchiveFilter('default')}
					>
						{t('sessionArchive.empty.viewOthers')}
					</button>
				</div>
			) : (
				<>
					{visibleToday.length > 0 ? (
						<>
							<div className="ref-editor-chat-history-section-label">{t('app.today')}</div>
							<div className="ref-editor-chat-history-list">
								{visibleToday.map((th) => renderThreadItem(th))}
							</div>
						</>
					) : null}
					{visibleEarlier.length > 0 ? (
						<>
							<div className="ref-editor-chat-history-section-label ref-editor-chat-history-section-label--arch">
								{t('app.earlier')}
							</div>
							<div className="ref-editor-chat-history-list">
								{visibleEarlier.map((th) => renderThreadItem(th))}
							</div>
						</>
					) : null}
					{watermarks.canToggle('editor-history') ? (
						<SessionOverflowButton
							t={t}
							hiddenCount={watermarks.hiddenCountFor('editor-history')}
							expanded={watermarks.expandedFor('editor-history')}
							onToggle={() => watermarks.toggle('editor-history')}
							className="ref-editor-chat-history-overflow"
						/>
					) : null}
				</>
			)}
		</>
	);
}

/** 无关注状态时用的空集合，避免每次渲染新建引用。 */
const EMPTY_ATTENTION_IDS: ReadonlySet<string> = new Set();
