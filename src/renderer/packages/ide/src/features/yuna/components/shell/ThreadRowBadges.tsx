/**
 * 会话列表行徽标（Current / Fork）：
 * 当前会话展示 Current；存在 fork 来源时展示 Fork，并以其父会话标题作为原生 title 提示；
 * 普通会话（既非当前又无 fork 来源）不渲染任何徽标。
 */
import { memo } from 'react';
import { useI18n } from '../../i18n';

type Props = {
	/** 是否为当前会话行（Current 徽标） */
	isCurrent: boolean;
	/** 是否为 fork 会话行（Fork 徽标） */
	isFork: boolean;
	/** fork 来源父会话标题（父会话不在现有列表时不传，回落通用提示） */
	forkParentTitle?: string;
};

/** 会话行徽标组（无徽标时返回 null，避免空节点参与布局） */
export const ThreadRowBadges = memo(function ThreadRowBadges({
	isCurrent,
	isFork,
	forkParentTitle,
}: Props) {
	const { t } = useI18n();
	if (!isCurrent && !isFork) {
		return null;
	}
	/** Fork 徽标 title：优先父会话标题，缺失时回落通用文案 */
	const forkTitle = forkParentTitle
		? t('agent.thread.forkedFrom', { title: forkParentTitle })
		: t('agent.thread.forkedUnknownParent');
	return (
		<span className="ref-thread-badges">
			{isCurrent ? (
				<span className="ref-msg-aside-badge ref-thread-badge ref-thread-badge--current">
					{t('agent.thread.badgeCurrent')}
				</span>
			) : null}
			{isFork ? (
				<span
					className="ref-msg-aside-badge ref-thread-badge ref-thread-badge--fork"
					title={forkTitle}
				>
					{t('agent.thread.badgeFork')}
				</span>
			) : null}
		</span>
	);
});
