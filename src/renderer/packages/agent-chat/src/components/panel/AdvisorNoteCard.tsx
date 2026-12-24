import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import type { ChatAdvisorMeta } from '../../types/threadTypes';

type Props = {
	/** 审查建议元数据（分级旁注 + 产出时间） */
	meta: ChatAdvisorMeta;
};

/** 严重级样式类：blocker/concern/nit 三档 */
function severityClass(severity: string): string {
	if (severity === 'blocker') {
		return 'ref-advisor-badge--blocker';
	}
	if (severity === 'concern') {
		return 'ref-advisor-badge--concern';
	}
	return 'ref-advisor-badge--nit';
}

/** 严重级文案键 */
function severityLabelKey(severity: string): string {
	if (severity === 'blocker') {
		return 'agent.advisorNote.severity.blocker';
	}
	if (severity === 'concern') {
		return 'agent.advisorNote.severity.concern';
	}
	return 'agent.advisorNote.severity.nit';
}

/** 审查建议卡片（aside 消息）：默认展开，点击标题行切换收起/展开 */
export function AdvisorNoteCard({ meta }: Props) {
	const { t } = useI18n();
	/** 展开态：默认展开以直接暴露审查结论 */
	const [expanded, setExpanded] = useState(true);

	/** 建议条数（标题行徽标） */
	const count = useMemo(() => meta.notes.length, [meta.notes.length]);

	/** 切换展开/收起 */
	const toggleExpanded = useCallback(() => {
		setExpanded((value) => !value);
	}, []);

	return (
		<div className="ref-msg-aside ref-advisor-card" role="note" aria-label={t('agent.advisorNote.cardTitle')}>
			{/* 标题行即切换按钮：整行可点，右侧箭头指示当前状态 */}
			<button
				type="button"
				className="ref-msg-aside-head"
				aria-expanded={expanded}
				title={expanded ? t('agent.advisorNote.collapse') : t('agent.advisorNote.expand')}
				onClick={toggleExpanded}
			>
				<span className="ref-msg-aside-title">{t('agent.advisorNote.cardTitle')}</span>
				<span className="ref-msg-aside-badge ref-advisor-badge">{t('agent.advisorNote.count', { count })}</span>
				<span className={`ref-msg-aside-chevron${expanded ? ' ref-msg-aside-chevron--open' : ''}`} aria-hidden />
			</button>
			{/* 展开态正文：逐条展示严重级与建议文本 */}
			{expanded ? (
				<ul className="ref-advisor-list">
					{meta.notes.map((note, index) => (
						<li key={`${note.severity}-${index}`} className="ref-advisor-item">
							<span className={`ref-advisor-badge ${severityClass(note.severity)}`}>
								{t(severityLabelKey(note.severity))}
							</span>
							<span className="ref-advisor-text">{note.text}</span>
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}
