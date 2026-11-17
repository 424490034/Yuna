import { useCallback, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';

interface Props {
	/** 父级 assistant 复述子代理回复的完整原文（展开后展示） */
	content: string;
}

/** 子代理结果汇总条（assistant 复述折叠）：默认一行，展开显示完整原文 */
export function SubAgentDigestCard({ content }: Props) {
	const { t } = useI18n();
	/** 展开态：默认收起，避免父级复述占用主对话空间 */
	const [expanded, setExpanded] = useState(false);

	/** 切换展开/收起 */
	const toggleExpanded = useCallback(() => {
		setExpanded((value) => !value);
	}, []);

	return (
		<div
			className="ref-msg-aside ref-msg-subagent-digest"
			role="note"
			data-role="subagent-digest"
			aria-label={t('agent.subAgentDigest.ariaLabel')}
		>
			{/* 标题行即切换按钮：整行可点，右侧箭头指示当前状态 */}
			<button
				type="button"
				className="ref-msg-aside-head"
				aria-expanded={expanded}
				title={expanded ? t('agent.subAgentDigest.collapse') : t('agent.subAgentDigest.expand')}
				onClick={toggleExpanded}
			>
				<span className="ref-msg-aside-title">{t('agent.subAgentDigest.title')}</span>
				<span className="ref-msg-subagent-digest-action">
					{expanded ? t('agent.subAgentDigest.collapse') : t('agent.subAgentDigest.expand')}
				</span>
				<span className={`ref-msg-aside-chevron${expanded ? ' ref-msg-aside-chevron--open' : ''}`} aria-hidden />
			</button>
			{/* 展开态正文：保留父级复述完整原文，模型上下文与存储不受影响 */}
			{expanded ? <pre className="ref-msg-aside-body ref-msg-subagent-digest-body">{content}</pre> : null}
		</div>
	);
}
