/** 宽抽屉后台任务详情：全部任务、状态、进度、文件变更与运行耗时。 */
import type { TFunction } from '../../../i18n';
import { useSessionOverviewClock } from '../../../hooks/useSessionOverviewClock';
import type { SessionOverviewDiagnostics } from '../../../utils/sessionOverviewDiagnostics';
import {
	asyncJobStatusKey,
	formatCompactDuration,
} from '../../../utils/sessionOverviewFormat';

/** 后台任务详情入参 */
export interface SessionOverviewJobsDetailProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 共享诊断模型 */
	readonly diagnostics: SessionOverviewDiagnostics;
	/** 加载状态 */
	readonly loading: boolean;
	/** 错误文案 */
	readonly error: string | null;
}

/** 后台任务完整详情列表 */
export function SessionOverviewJobsDetail({
	t,
	diagnostics,
	loading,
	error,
}: SessionOverviewJobsDetailProps) {
	/** 运行中任务的时长来源；仅存在运行中任务时每秒刷新 */
	const now = useSessionOverviewClock(diagnostics.jobSummary.running > 0);
	if (diagnostics.jobs.length === 0) {
		return (
			<div className="ref-session-overview-empty">
				{loading ? t('agent.asyncJobs.loading') : error || t('agent.sessionOverview.jobs.empty')}
			</div>
		);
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
			<div className="ref-session-overview-detail-list">
				{diagnostics.jobs.map(({ key, job, running, durationMs, fileCount }) => {
					const liveDurationMs =
						running && Number.isFinite(job.startTime) ? Math.max(0, now - job.startTime) : durationMs;
					const commandNames = (job.commands ?? [])
						.map((command) => command.name ?? command.label)
						.filter(Boolean);
					return (
						<div key={key} className="ref-session-overview-detail-item ref-session-overview-job-item">
							<div className="ref-session-overview-row-head">
								<strong className="ref-session-overview-row-title" title={job.label}>
									{job.label}
								</strong>
								<span className={`ref-session-overview-row-status is-${job.status}`}>
									{t(asyncJobStatusKey(job.status))}
								</span>
							</div>
							<div className="ref-session-overview-job-meta">
								<span>{job.type}</span>
								{liveDurationMs !== null ? (
									<span>{`${t('agent.sessionOverview.detail.jobs.duration')} ${formatCompactDuration(liveDurationMs) || '—'}`}</span>
								) : null}
								{fileCount > 0 ? (
									<span>{t('agent.sessionOverview.detail.jobs.files', { count: fileCount })}</span>
								) : null}
								{commandNames.length > 0 ? (
									<span title={commandNames.join(' → ')}>
										{t('agent.sessionOverview.detail.jobs.commands', { count: commandNames.length })}
									</span>
								) : null}
							</div>
							{job.step || job.progressText ? (
								<div className="ref-session-overview-job-progress">
									{job.step ?? job.progressText}
								</div>
							) : null}
							{job.fileChanges && job.fileChanges.files.length > 0 ? (
								<div className="ref-session-overview-job-files" title={job.fileChanges.files.join('\n')}>
									{job.fileChanges.files.slice(0, 4).join(', ')}
									{job.fileChanges.files.length > 4 ? ' …' : ''}
								</div>
							) : null}
						</div>
					);
				})}
			</div>
		</>
	);
}
