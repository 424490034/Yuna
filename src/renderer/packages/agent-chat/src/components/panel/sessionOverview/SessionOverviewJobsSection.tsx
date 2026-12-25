/** 会话总览后台任务分区：复用现有任务快照，只读列表并可跳转任务标签页。 */
import type { TFunction } from '../../../i18n';
import { useAsyncJobs } from '../../../hooks/useAsyncJobs';
import { asyncJobStatusKey } from '../../../utils/sessionOverviewFormat';

/** 后台任务分区入参 */
export interface SessionOverviewJobsSectionProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 当前线程 id（用于过滤本线程任务） */
	readonly threadId: string | null;
	/** 打开既有「后台任务」标签页 */
	readonly onOpenJobsView: () => void;
}

/** 单次最多列出的任务行数 */
const MAX_ROWS = 5;

/** 后台任务分区：仅在分区展开挂载时拉取一次并跟随既有兜底轮询。 */
export function SessionOverviewJobsSection({ t, threadId, onOpenJobsView }: SessionOverviewJobsSectionProps) {
	/** 当前线程的任务快照（复用既有轮询/错误处理） */
	const { jobs, loading, error } = useAsyncJobs(true, threadId);
	if (jobs.length === 0) {
		/** 空态文案：加载中优先 */
		const emptyText = loading ? t('agent.asyncJobs.loading') : error || t('agent.sessionOverview.jobs.empty');
		return <div className="ref-session-overview-empty">{emptyText}</div>;
	}
	return (
		<>
			{jobs.slice(0, MAX_ROWS).map((job) => (
				<div key={job.id} className="ref-session-overview-row ref-session-overview-row--static">
					<span className="ref-session-overview-row-title" title={job.label}>
						{job.label}
					</span>
					<span className={`ref-session-overview-row-status is-${job.status}`}>
						{t(asyncJobStatusKey(job.status))}
					</span>
				</div>
			))}
			<button type="button" className="ref-session-overview-link" onClick={onOpenJobsView}>
				{t('agent.sessionOverview.jobs.viewAll')}
			</button>
		</>
	);
}
