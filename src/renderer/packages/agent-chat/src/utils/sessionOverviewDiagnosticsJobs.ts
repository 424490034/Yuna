/** 会话诊断的后台任务展示行与状态汇总（纯函数）。 */
import type { AsyncJobSnapshot } from '../types/asyncJobTypes';

/** 后台任务展示行 */
export interface SessionOverviewJobView {
	/** 稳定 key */
	readonly key: string;
	/** 任务快照 */
	readonly job: AsyncJobSnapshot;
	/** 展示耗时（运行中依赖 now） */
	readonly durationMs: number | null;
	/** 是否运行中 */
	readonly running: boolean;
	/** 文件变更数 */
	readonly fileCount: number;
}

/** 后台任务状态汇总 */
export interface SessionOverviewJobSummary {
	/** 总数 */
	readonly total: number;
	/** 运行中 */
	readonly running: number;
	/** 已完成 */
	readonly completed: number;
	/** 失败 */
	readonly failed: number;
	/** 已取消 */
	readonly cancelled: number;
}

/** 读取有限数值 */
function isFiniteNumber(value: number | null | undefined): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

/** 构建后台任务展示行 */
export function buildJobViews(
	jobs: readonly AsyncJobSnapshot[],
	now: number | null,
): SessionOverviewJobView[] {
	return jobs.map((job) => {
		const running = job.status === 'running';
		const startedAt = isFiniteNumber(job.startTime) ? job.startTime : null;
		const endedAt = isFiniteNumber(job.endTime) ? job.endTime : running && isFiniteNumber(now) ? now : null;
		const durationMs =
			startedAt !== null && endedAt !== null ? Math.max(0, endedAt - startedAt) : null;
		return {
			key: job.id,
			job,
			durationMs,
			running,
			fileCount: job.fileChanges?.count ?? 0,
		};
	});
}

/** 汇总后台任务状态 */
export function buildJobSummary(rows: readonly SessionOverviewJobView[]): SessionOverviewJobSummary {
	const summary = { total: rows.length, running: 0, completed: 0, failed: 0, cancelled: 0 };
	for (const { job } of rows) {
		if (job.status === 'running') {
			summary.running += 1;
		} else if (job.status === 'completed') {
			summary.completed += 1;
		} else if (job.status === 'failed') {
			summary.failed += 1;
		} else if (job.status === 'cancelled') {
			summary.cancelled += 1;
		}
	}
	return summary;
}
