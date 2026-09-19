import { useI18n } from '../../i18n/I18nContext';
import type { ChatAsyncJobMeta } from '../../types/threadTypes';

type Props = {
	/** 任务元数据（jobId/类型/状态/开始时间/标签） */
	meta: ChatAsyncJobMeta;
	/** 投递结果正文（任务原始输出或错误文本） */
	content: string;
};

/** 状态徽标样式类：completed=成功色 / 其余=错误色（cancelled 不投递不会出现） */
function statusClass(status: string): string {
	return status === 'completed' ? 'ref-msg-aside-badge--ok' : 'ref-msg-aside-badge--err';
}

/** 后台任务结果投递卡片（aside 消息）：只读展示，不提供 inline-resend 编辑入口 */
export function AsyncJobAsideCard({ meta, content }: Props) {
	const { t } = useI18n();
	/** 状态文案：completed/failed 两态（cancelled 任务不投递） */
	const statusLabel =
		meta.status === 'completed' ? t('agent.asyncJob.statusCompleted') : t('agent.asyncJob.statusFailed');

	return (
		<div
			className="ref-msg-aside"
			role="note"
			data-job-status={meta.status}
			data-job-id={meta.jobId}
			aria-label={t('agent.asyncJob.cardTitle')}
		>
			<div className="ref-msg-aside-head">
				<span className="ref-msg-aside-title">{t('agent.asyncJob.cardTitle')}</span>
				<span className={`ref-msg-aside-badge ${statusClass(meta.status)}`}>{statusLabel}</span>
			</div>
			{meta.label ? <div className="ref-msg-aside-label">{meta.label}</div> : null}
			{content ? <pre className="ref-msg-aside-body">{content}</pre> : null}
			<div className="ref-msg-aside-foot">{meta.jobId}</div>
		</div>
	);
}
