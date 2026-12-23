/**
 * cleanseProgressCore 单测 — CL5 进度归约与终态收敛
 * 覆盖：轮次/批次进度、已修复累计、不可定位与失败计数、失败态。
 */
import {
	completeCleanseSnapshot,
	createCleanseSnapshot,
	failCleanseSnapshot,
	reduceCleanseProgress,
} from '../../../../../../agent-chat/src/utils/cleanseProgressCore';

describe('cleanseProgressCore', () => {
	it('归约轮次与批次事件得到状态卡快照', () => {
		let snapshot = createCleanseSnapshot('run-1');
		snapshot = reduceCleanseProgress(snapshot, { type: 'round-start', round: 1, totalDiagnostics: 4 });
		snapshot = reduceCleanseProgress(snapshot, {
			type: 'batch-start',
			round: 1,
			batchIndex: 0,
			totalBatches: 2,
			activeBefore: 0,
			activeAfter: 1,
		});
		snapshot = reduceCleanseProgress(snapshot, {
			type: 'batch-finish',
			round: 1,
			batchIndex: 0,
			totalBatches: 2,
			activeBefore: 1,
			activeAfter: 0,
			success: true,
		});
		snapshot = reduceCleanseProgress(snapshot, { type: 'round-finish', round: 1, remaining: 2, repaired: 2 });
		expect(snapshot).toMatchObject({
			phase: 'running',
			round: 1,
			currentBatch: 1,
			totalBatches: 2,
			activeBatches: 0,
			totalDiagnostics: 4,
			repaired: 2,
			remaining: 2,
		});
	});

	it('完成报告收敛已修复/未修复/跳过/失败计数', () => {
		const running = createCleanseSnapshot('run-2');
		const done = completeCleanseSnapshot(
			running,
			{
				status: 'unresolved',
				rounds: 2,
				totalInitial: 5,
				totalRepaired: 3,
				totalRemaining: 1,
				remainingDiagnostics: [],
				unlocatableDiagnostics: [{ checker: 'tsc', severity: 'error', message: '无行号' }],
				failureContexts: [{ stage: 'verify', checker: 'tsc', error: '验证失败' }],
			},
			[{ label: 'cargo clippy (.)', language: 'Rust', reason: 'executable not found' }],
		);
		expect(done).toMatchObject({
			phase: 'done',
			round: 2,
			totalDiagnostics: 5,
			repaired: 3,
			remaining: 1,
			unlocatable: 1,
			failureCount: 1,
		});
		expect(done.skipped).toHaveLength(1);
	});

	it('中止报告收敛为已停止态而非失败态', () => {
		const aborted = completeCleanseSnapshot(
			createCleanseSnapshot('run-4'),
			{
				status: 'aborted',
				rounds: 1,
				totalInitial: 2,
				totalRepaired: 1,
				totalRemaining: 1,
				remainingDiagnostics: [],
			},
			[],
		);
		expect(aborted.phase).toBe('aborted');
		expect(aborted.error).toBe('清理修复已取消');
	});

	it('失败事件收敛失败态并保留原因', () => {
		const failed = failCleanseSnapshot(createCleanseSnapshot('run-3'), '扫描失败');
		expect(failed.phase).toBe('failed');
		expect(failed.error).toBe('扫描失败');
	});
});
