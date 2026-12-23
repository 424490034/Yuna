/**
 * 清理修复进度归约（CL5）
 * 从主进程事件序列还原状态卡快照；纯函数，便于单测与重放。
 */
import type {
	CleanseProgressEventView,
	CleanseReportView,
	CleanseRunSnapshot,
	CleanseSkippedCheckerView,
} from '../types/cleanseTypes';

/** 创建运行中初始快照 */
export function createCleanseSnapshot(runId: string): CleanseRunSnapshot {
	return {
		runId,
		phase: 'running',
		round: 0,
		currentBatch: 0,
		totalBatches: 0,
		activeBatches: 0,
		totalDiagnostics: 0,
		repaired: 0,
		remaining: 0,
		skipped: [],
		unlocatable: 0,
		failureCount: 0,
	};
}

/** 归约一条进度事件 */
export function reduceCleanseProgress(
	snapshot: CleanseRunSnapshot,
	event: CleanseProgressEventView,
): CleanseRunSnapshot {
	switch (event.type) {
		case 'round-start':
			return {
				...snapshot,
				round: event.round,
				currentBatch: 0,
				totalBatches: 0,
				activeBatches: 0,
				totalDiagnostics: Math.max(snapshot.totalDiagnostics, event.totalDiagnostics),
				remaining: event.totalDiagnostics,
			};
		case 'batch-start':
			return {
				...snapshot,
				currentBatch: event.batchIndex + 1,
				totalBatches: event.totalBatches,
				activeBatches: event.activeAfter,
			};
		case 'batch-finish':
			return {
				...snapshot,
				activeBatches: event.activeAfter,
			};
		case 'round-finish':
			return {
				...snapshot,
				round: event.round,
				activeBatches: 0,
				repaired: snapshot.repaired + event.repaired,
				remaining: event.remaining,
			};
		default:
			return snapshot;
	}
}

/** 用完成报告收敛终态快照 */
export function completeCleanseSnapshot(
	snapshot: CleanseRunSnapshot,
	report: CleanseReportView,
	skipped: readonly CleanseSkippedCheckerView[],
): CleanseRunSnapshot {
	return {
		...snapshot,
		phase: report.status === 'aborted' ? 'aborted' : 'done',
		round: report.rounds,
		activeBatches: 0,
		totalDiagnostics: report.totalInitial,
		repaired: report.totalRepaired,
		remaining: report.totalRemaining,
		skipped: [...skipped],
		unlocatable: report.unlocatableDiagnostics?.length ?? 0,
		failureCount: report.failureContexts?.length ?? 0,
		...(report.status === 'aborted' ? { error: '清理修复已取消' } : {}),
	};
}

/** 用失败事件收敛终态快照 */
export function failCleanseSnapshot(snapshot: CleanseRunSnapshot, error: string): CleanseRunSnapshot {
	return { ...snapshot, phase: 'failed', activeBatches: 0, error };
}
