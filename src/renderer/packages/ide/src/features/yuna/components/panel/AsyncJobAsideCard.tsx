import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import type { ChatAsyncJobMeta } from '../../types/threadTypes';
import { stripSystemNoticeEnvelope, summarizeSystemNotice } from '../../utils/systemNoticeText';

type Props = {
	/** 任务元数据（jobId/类型/状态/开始时间/标签） */
	meta: ChatAsyncJobMeta;
	/** 投递结果正文（任务原始输出或错误文本） */
	content: string;
};

/** 展开态记忆集合（按 jobId，内存态）：跨消息区重挂载保留用户手动展开的卡片，应用重启后复位为默认收起 */
const expandedJobIds = new Set<string>();

/** 外部展开请求事件名（toast 点击跳转定位投递卡时由宿主派发） */
export const ASIDE_EXPAND_EVENT = 'ref-aside-expand';

/** 状态徽标样式类：completed=成功色 / 其余=错误色（cancelled 不投递不会出现） */
function statusClass(status: string): string {
	return status === 'completed' ? 'ref-msg-aside-badge--ok' : 'ref-msg-aside-badge--err';
}

/** 投递身份标注：system-notice=系统事件通知（非用户发言，渲染层显式标注来源） */
const SYSTEM_NOTICE_ORIGIN = 'system-notice';

/** 后台任务结果投递卡片（aside 消息）：默认收起仅展示标题行，点击标题行整行切换展开/收起 */
export function AsyncJobAsideCard({ meta, content }: Props) {
	const { t } = useI18n();
	/** 展开态：默认收起，重挂载时按 jobId 恢复上次手动展开的卡片 */
	const [expanded, setExpanded] = useState(() => expandedJobIds.has(meta.jobId));
	/** 卡片根节点引用：承载外部展开请求事件监听 */
	const rootRef = useRef<HTMLDivElement | null>(null);

	/** 状态文案：completed/failed 两态（cancelled 任务不投递） */
	const statusLabel =
		meta.status === 'completed' ? t('agent.asyncJob.statusCompleted') : t('agent.asyncJob.statusFailed');

	/** 是否系统事件通知投递（标注来源，让用户区分「系统通知」与「用户发言」） */
	const isSystemNotice = meta.origin === SYSTEM_NOTICE_ORIGIN;

	/** 展示正文：剥离模型侧系统事件信封（写给模型的指令不该出现在用户可见的卡片里） */
	const displayContent = useMemo(() => {
		const notice = meta.notice;
		const withoutNoticePrefix =
			notice && notice.length > 0 && content.startsWith(notice)
				? content.slice(notice.length).trim()
				: content;
		// info 历史后台任务只在正文里保留 <system-notice> 信封，渲染层统一剥离标签
		return stripSystemNoticeEnvelope(withoutNoticePrefix);
	}, [content, meta.notice]);

	/** 收起态摘要：压缩空白后单行展示，完整正文由展开态承载 */
	const summary = useMemo(() => summarizeSystemNotice(displayContent), [displayContent]);

	/** 切换展开/收起并同步 jobId 记忆集合（以集合为唯一事实源，updater 保持纯函数） */
	const toggleExpanded = useCallback(() => {
		const next = !expandedJobIds.has(meta.jobId);
		if (next) {
			expandedJobIds.add(meta.jobId);
		} else {
			expandedJobIds.delete(meta.jobId);
		}
		setExpanded(next);
	}, [meta.jobId]);

	// info 监听外部展开请求（toast 点击跳转定位投递卡时派发）：自动展开以露出结果正文
	useEffect(() => {
		const el = rootRef.current;
		if (!el) {
			return;
		}
		const onExpandRequest = () => {
			expandedJobIds.add(meta.jobId);
			setExpanded(true);
		};
		el.addEventListener(ASIDE_EXPAND_EVENT, onExpandRequest);
		return () => el.removeEventListener(ASIDE_EXPAND_EVENT, onExpandRequest);
	}, [meta.jobId]);

	return (
		<div
			ref={rootRef}
			className="ref-msg-aside"
			role="note"
			data-job-status={meta.status}
			data-job-id={meta.jobId}
			aria-label={t('agent.asyncJob.cardTitle')}
		>
			{/* 标题行即切换按钮：整行可点，右侧箭头指示当前状态 */}
			<button
				type="button"
				className="ref-msg-aside-head"
				aria-expanded={expanded}
				title={expanded ? t('agent.asyncJob.collapse') : t('agent.asyncJob.expand')}
				onClick={toggleExpanded}
			>
				<span className="ref-msg-aside-title">{t('agent.asyncJob.cardTitle')}</span>
				{isSystemNotice ? (
					<span className="ref-msg-aside-origin">{t('agent.asyncJob.systemNotice')}</span>
				) : null}
				<span className={`ref-msg-aside-badge ${statusClass(meta.status)}`}>{statusLabel}</span>
				{/* 收起态一句话摘要：只预览任务输出开头，完整文本展开后可见 */}
				{!expanded && summary ? (
					<span className="ref-msg-aside-summary" title={summary}>
						{summary}
					</span>
				) : null}
				<span className={`ref-msg-aside-chevron${expanded ? ' ref-msg-aside-chevron--open' : ''}`} aria-hidden />
			</button>
			{/* 展开态正文：命令标签 / 完整输出 / jobId，收起时全部隐藏 */}
			{expanded ? (
				<>
					{meta.label ? <div className="ref-msg-aside-label">{meta.label}</div> : null}
					{displayContent ? <pre className="ref-msg-aside-body">{displayContent}</pre> : null}
					<div className="ref-msg-aside-foot">{meta.jobId}</div>
				</>
			) : null}
		</div>
	);
}
