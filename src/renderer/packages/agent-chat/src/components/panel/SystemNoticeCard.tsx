import { useCallback, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import { stripSystemNoticeEnvelope, summarizeSystemNotice } from '../../utils/systemNoticeText';

type Props = {
	/** 通知消息落库正文（系统事件信封 + 报告正文） */
	content: string;
};

/**
 * 异步通知系统事件卡（aside 消息）：
 * notify 命中批次以 user 角色落库投喂模型（保护 prompt cache 稳定前缀），
 * 展示层据此渲染为折叠系统卡而非用户气泡；信封是写给模型的指令，不展示。
 */
export function SystemNoticeCard({ content }: Props) {
	const { t } = useI18n();
	/** 展开态：默认收起（单行摘要预览，命中详情按需查看） */
	const [expanded, setExpanded] = useState(false);

	/** 切换展开/收起 */
	const toggleExpanded = useCallback(() => {
		setExpanded((v) => !v);
	}, []);

	/** 剥离信封后的通知正文（报告分段标题 + 命中行） */
	const body = stripSystemNoticeEnvelope(content);
	/** 折叠态单行摘要 */
	const summary = summarizeSystemNotice(content);

	return (
		<div className="ref-msg-aside" role="note" aria-label={t('agent.asyncJob.systemNotice')}>
			{/* 标题行即切换按钮：整行可点，右侧箭头指示当前状态 */}
			<button
				type="button"
				className="ref-msg-aside-head"
				aria-expanded={expanded}
				title={expanded ? t('agent.systemNotice.collapse') : t('agent.systemNotice.expand')}
				onClick={toggleExpanded}
			>
				<span className="ref-msg-aside-title">{t('agent.asyncJob.systemNotice')}</span>
				<span className={`ref-msg-aside-chevron${expanded ? ' ref-msg-aside-chevron--open' : ''}`} aria-hidden />
			</button>
			{/* 折叠态单行摘要；展开态展示剥离信封后的完整通知正文 */}
			{expanded ? (
				<pre className="ref-msg-compaction-body">{body}</pre>
			) : (
				<p className="ref-msg-compaction-summary">
					<span className="ref-msg-compaction-summary-text">{summary}</span>
				</p>
			)}
		</div>
	);
}
