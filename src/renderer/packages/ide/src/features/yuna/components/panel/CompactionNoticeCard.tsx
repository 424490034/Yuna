import { useCallback, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import type { ChatCompactionMeta } from '../../types/threadTypes';

type Props = {
	/** 压缩元数据（压缩条数 / 保留条数 / 估算释放 token） */
	meta: ChatCompactionMeta;
	/** 摘要或压缩标记正文（展开后展示） */
	content: string;
};

/**
 * 上下文压缩分隔线（折叠式全量视图）：
 * 历史原文始终内联可见，压缩点仅渲染一条轻量锚线；
 * 默认收起，点击展开摘要正文——避免卡片刷屏干扰历史对话浏览
 */
export function CompactionNoticeCard({ meta, content }: Props) {
	const { t } = useI18n();
	/** 展开态：默认收起（摘要正文按需查看） */
	const [expanded, setExpanded] = useState(false);

	/** 切换展开/收起 */
	const toggleExpanded = useCallback(() => {
		setExpanded((v) => !v);
	}, []);

	/** 徽标文案：budget 级别为不可逆裁剪（原文已丢弃），措辞与可恢复的摘要/兜底压缩区分 */
	const badge =
		meta.level === 'budget'
			? t('agent.compaction.badgeTrimmed', { count: meta.compressedCount })
			: typeof meta.freedTokens === 'number'
				? t('agent.compaction.badgeFreed', {
						count: meta.compressedCount,
						freed: meta.freedTokens,
					})
				: t('agent.compaction.badge', { count: meta.compressedCount });

	// info 历史压缩（已被后续压缩取代）：摘要正文降级为占位，避免重复展示大段旧摘要
	const bodyText = meta.superseded ? t('agent.compaction.superseded') : content;

	return (
		<div
			className="ref-msg-compaction"
			role="note"
			data-compaction-level={meta.level}
			data-compaction-at={meta.at}
			aria-label={t('agent.compaction.cardTitle')}
		>
			{/* 锚线行即切换按钮：虚线 + 圆点 + 标题 + 徽标，整行可点 */}
			<button
				type="button"
				className="ref-msg-compaction-anchor"
				aria-expanded={expanded}
				title={expanded ? t('agent.compaction.collapse') : t('agent.compaction.expand')}
				onClick={toggleExpanded}
			>
				<span className="ref-msg-compaction-line" aria-hidden />
				<span className="ref-msg-compaction-dot" aria-hidden />
				<span className="ref-msg-compaction-title">{t('agent.compaction.cardTitle')}</span>
				<span
					className={`ref-msg-aside-badge ${
						meta.deadEndWarning ? 'ref-msg-aside-badge--warn' : 'ref-msg-aside-badge--ok'
					}`}
				>
					{badge}
				</span>
				<span className="ref-msg-compaction-dot" aria-hidden />
				<span className="ref-msg-compaction-line" aria-hidden />
				<span
					className={`ref-msg-aside-chevron${expanded ? ' ref-msg-aside-chevron--open' : ''}`}
					aria-hidden
				/>
			</button>
			{/* 折叠态显示用短摘要：只做预览，展开后以完整摘要正文为准 */}
			{!expanded && meta.displaySummary ? (
				<p className="ref-msg-compaction-summary">
					<span className="ref-msg-compaction-summary-label">
						{t('agent.compaction.displaySummaryLabel')}
					</span>
					<span className="ref-msg-compaction-summary-text">{meta.displaySummary}</span>
				</p>
			) : null}
			{/* 死路告警：常驻展示（不随展开态隐藏），解释「压缩了仍然很满」的原因 */}
			{meta.deadEndWarning ? (
				<p className="ref-msg-aside-warning" role="alert">
					{meta.deadEndWarning}
				</p>
			) : null}
			{/* 展开态正文：摘要/压缩标记全文，收起时隐藏 */}
			{expanded && bodyText ? <pre className="ref-msg-compaction-body">{bodyText}</pre> : null}
		</div>
	);
}
