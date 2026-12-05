/**
 * 会话列表行徽标：
 * 按 Current > Fork > 中断/错误/中止 > Pinned 的优先级展示真实线程数据；
 * 数据缺失的徽标不渲染，Fork 徽标的原生 title 使用父会话标题。
 */
import { memo } from 'react';
import { useI18n } from '../../i18n';
import type { ThreadTurnStatus } from '../../types/threadTypes';
import { resolveThreadBadges } from '../../utils/threadRowBadgeModel';

type Props = {
	/** 是否为当前会话行（Current 徽标） */
	isCurrent: boolean;
	/** 是否为 fork 会话行（Fork 徽标） */
	isFork?: boolean;
	/** fork 来源父会话标题（父会话不在现有列表时不传，回落通用提示） */
	forkParentTitle?: string;
	/** 末轮状态（中断/错误/中止；缺省不渲染状态徽标） */
	turnStatus?: ThreadTurnStatus;
	/** 是否置顶（Pinned 徽标） */
	pinned?: boolean;
};

/** 会话行徽标组（无徽标时返回 null，避免空节点参与布局） */
export const ThreadRowBadges = memo(function ThreadRowBadges({
	isCurrent,
	isFork,
	forkParentTitle,
	turnStatus,
	pinned,
}: Props) {
	const { t } = useI18n();
	const badges = resolveThreadBadges({ isCurrent, isFork, turnStatus, pinned });
	if (badges.length === 0) {
		return null;
	}
	/** Fork 徽标 title：优先父会话标题，缺失时回落通用文案 */
	const forkTitle = forkParentTitle
		? t('agent.thread.forkedFrom', { title: forkParentTitle })
		: t('agent.thread.forkedUnknownParent');
	return (
		<span className="ref-thread-badges">
			{badges.map((badge) => (
				<span
					key={badge.kind}
					className={`ref-msg-aside-badge ref-thread-badge ref-thread-badge--${badge.kind}`}
					title={badge.kind === 'fork' ? forkTitle : undefined}
				>
					{t(badge.labelKey)}
				</span>
			))}
		</span>
	);
});
