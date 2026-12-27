/** 会话总览后台任务分区：状态摘要 + 只读任务列表并可跳转任务标签页。 */
import type { TFunction } from '../../../i18n';
import type { SessionOverviewDiagnostics } from '../../../utils/sessionOverviewDiagnostics';
import { asyncJobStatusKey, formatCompactDuration } from '../../../utils/sessionOverviewFormat';

/** 后台任务分区入参 */
export interface SessionOverviewJobsSectionProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 共享诊断模型 */
	readonly diagnostics: SessionOverviewDiagnostics;
	/** 是否正在加载任务快照 */
	readonly loading: boolean;
	/** 任务加载错误 */
	readonly error: string | null;
	/** 打开既有「后台任务」标签页 */
	readonly onOpenJobsView: () => void;
}

/** 单次最多列出的任务行数 */
const MAX_ROWS = 5;

/** 后台任务分区：仅在分区展开挂载时拉取一次并跟随既有兜底轮询。 */
export function SessionOverviewJobsSection({
	t,
	diagnostics,
	loading,
	error,
	onOpenJobsView,
}: SessionOverviewJobsSectionProps) {
	const jobs = diagnostics.jobs;
	if (jobs.length === 0) {
		/** 空态文案：加载中优先 */
		const emptyText = loading ? t('agent.asyncJobs.loading') : error || t('agent.sessionOverview.jobs.empty');
		return <div className="ref-session-overview-empty">{emptyText}</div>;
	}
	const summary = diagnostics.jobSummary;
	return (
		<>
			<div className="ref-session-overview-count-line">
				{t('agent.sessionOverview.jobs.summary', {
					running: summary.running,
					completed: summary.completed,
					failed: summary.failed,
					cancelled: summary.cancelled,
				})}
			</div>
			{jobs.slice(0, MAX_ROWS).map(({ key, job, durationMs, fileCount }) => (
				<div key={key} className="ref-session-overview-row ref-session-overview-row--static ref-session-overview-entity-row">
					<span className="ref-session-overview-row-head">
						<span className="ref-session-overview-row-title" title={job.label}>
							{job.label}
						</span>
						<span className={`ref-session-overview-row-status is-${job.status}`}>
							{t(asyncJobStatusKey(job.status))}
						</span>
					</span>
					<span className="ref-session-overview-row-meta">
						<span>{job.type}</span>
						{job.step || job.progressText ? (
							<span title={job.step ?? job.progressText}>{` · ${job.step ?? job.progressText}`}</span>
						) : null}
						{fileCount > 0 ? <span>{` · ${fileCount}`}</span> : null}
						{durationMs !== null ? (
							<span>{` · ${formatCompactDuration(durationMs) || '—'}`}</span>
						) : null}
					</span>
				</div>
			))}
			<button type="button" className="ref-session-overview-link" onClick={onOpenJobsView}>
				{t('agent.sessionOverview.jobs.viewAll')}
			</button>
		</>
	);
}
