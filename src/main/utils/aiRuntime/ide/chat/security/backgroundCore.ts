/**
 * 安全扫描后台执行：周期写入进度，并在总超时后落失败并停止子代理。
 */
import {
	finalizeSecurityScan,
	finalizeSecurityScanCancelled,
	finalizeSecurityScanFailed,
} from './finalizeCore';
import { isSecurityScanCancelled, updateSecurityScanOperation } from './operationsCore';
import {
	buildSecurityScanProgress,
	formatSecurityScanElapsed,
	resolveSecurityScanTimeoutMs,
	SECURITY_SCAN_PROGRESS_HEARTBEAT_MS,
} from './progressCore';
import type {
	SecurityScanSubagentProgress,
	SecurityScanTarget,
	SecurityScanToolDeps,
} from './types';

/**
 * 后台等待扫描终态（心跳进度 + 总超时收敛）。
 * @param input 依赖、运行/扫描 id、目标、子代理任务与超时
 */
export function runSecurityScanInBackground(input: {
	deps: SecurityScanToolDeps;
	operationId: string;
	scanId: string;
	target: SecurityScanTarget;
	taskId: string;
	timeoutMs?: number;
}): void {
	const { deps, operationId, scanId, target, taskId } = input;
	const startedAtMs = Date.now();
	const timeoutMs = resolveSecurityScanTimeoutMs(input.timeoutMs, deps.timeoutMs);
	let settled = false;
	let latest: SecurityScanSubagentProgress = { elapsedMs: 0 };
	let heartbeat: ReturnType<typeof setInterval> | undefined;
	let timeout: ReturnType<typeof setTimeout> | undefined;

	/** 写入当前进度（结算或取消后不再写入，避免终态被心跳覆盖） */
	const writeProgress = (): void => {
		if (settled || isSecurityScanCancelled(operationId)) return;
		updateSecurityScanOperation(operationId, 'running', {
			progress: buildSecurityScanProgress({ startedAtMs, latest }),
		});
	};

	/** 清理心跳与超时定时器 */
	const cleanup = (): void => {
		if (heartbeat !== undefined) clearInterval(heartbeat);
		if (timeout !== undefined) clearTimeout(timeout);
		heartbeat = undefined;
		timeout = undefined;
	};

	/** 单次结算（先置位再清理，防止超时与等待竞态重复落库） */
	const settle = async (task: () => Promise<void>): Promise<void> => {
		if (settled) return;
		settled = true;
		cleanup();
		await task();
	};

	heartbeat = setInterval(writeProgress, SECURITY_SCAN_PROGRESS_HEARTBEAT_MS);
	heartbeat.unref?.();
	timeout = setTimeout(() => {
		void settle(async () => {
			// info 已请求取消时超时不翻失败，落取消终态即可
			if (isSecurityScanCancelled(operationId)) {
				await finalizeSecurityScanCancelled({ deps, operationId, scanId, target }).catch(
					() => undefined,
				);
				return;
			}
			// info 超时先停止子代理再落失败态：落库可能较慢，避免停止动作被持久化阻塞
			if (deps.stopSubagent) await deps.stopSubagent(taskId).catch(() => false);
			await finalizeSecurityScanFailed({
				deps,
				operationId,
				scanId,
				target,
				message: `扫描超时（已等待 ${formatSecurityScanElapsed(timeoutMs)}）`,
			});
		});
	}, timeoutMs);
	timeout.unref?.();

	void (async () => {
		try {
			const waited = await deps.waitSubagent(taskId, (progress) => {
				latest = {
					elapsedMs: progress.elapsedMs,
					...(progress.lastOutput ? { lastOutput: progress.lastOutput } : {}),
					...(progress.completionPercent !== undefined
						? { completionPercent: progress.completionPercent }
						: {}),
				};
				writeProgress();
			});
			await settle(() => finalizeSecurityScan({ deps, operationId, scanId, target, waited }));
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			await settle(() =>
				finalizeSecurityScanFailed({ deps, operationId, scanId, target, message }),
			);
		}
	})();
}
