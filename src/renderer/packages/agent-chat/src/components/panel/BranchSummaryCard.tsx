import { useCallback, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import type { ChatBranchSummaryMeta } from '../../types/threadTypes';

interface Props {
	/** 分支摘要元数据（来源分支 + 正文 + 可选详情） */
	meta: ChatBranchSummaryMeta;
}

/**
 * 分支摘要折叠卡：默认收起，仅展示标题与来源分支；
 * 展开后以安全 pre 展示摘要正文（长文由共享正文块限高滚动）与可选详情。
 */
export function BranchSummaryCard({ meta }: Props) {
	const { t } = useI18n();
	/** 展开态（默认收起，避免长摘要占据消息流） */
	const [expanded, setExpanded] = useState(false);

	/** 切换展开/收起（纯 UI 状态，防重复点击由状态自身收敛） */
	const toggleExpanded = useCallback(() => {
		setExpanded((value) => !value);
	}, []);

	// info 摘要正文去空白判定（空摘要不渲染空卡）
	const summary = meta.summary.trim();
	if (!summary) {
		return null;
	}
	// info 来源分支 id（缺省不展示来源标签）
	const source = meta.fromId?.trim();
	// info 可选详情正文（缺省不展示）
	const details = meta.details?.trim();

	return (
		<div
			className="ref-msg-compaction ref-msg-compaction--branch"
			role="note"
			data-role="branch-summary-card"
			aria-label={t('agent.branchSummary.cardTitle')}
		>
			{/* 锚线行即切换按钮：复用压缩卡视觉，附加来源标签 */}
			<button
				type="button"
				className="ref-msg-compaction-anchor"
				aria-expanded={expanded}
				title={expanded ? t('agent.branchSummary.collapse') : t('agent.branchSummary.expand')}
				onClick={toggleExpanded}
			>
				<span className="ref-msg-compaction-line" aria-hidden />
				<span className="ref-msg-compaction-dot" aria-hidden />
				<span className="ref-msg-compaction-title">{t('agent.branchSummary.cardTitle')}</span>
				{source ? (
					<span className="ref-msg-compaction-source" data-role="branch-summary-source">
						{t('agent.branchSummary.source', { source })}
					</span>
				) : null}
				<span className="ref-msg-compaction-line" aria-hidden />
				<span
					className={`ref-msg-aside-chevron${expanded ? ' ref-msg-aside-chevron--open' : ''}`}
					aria-hidden
				/>
			</button>
			{/* 展开态正文：摘要与可选详情均以安全 pre 呈现，长文限高滚动 */}
			{expanded ? (
				<div data-role="branch-summary-body">
					<pre className="ref-msg-compaction-body">{summary}</pre>
					{details ? (
						<pre className="ref-msg-compaction-body" data-role="branch-summary-details">
							{details}
						</pre>
					) : null}
				</div>
			) : null}
		</div>
	);
}
