/**
 * 安全扫描启动核心：派发 security-reviewer 后立即返回，后台等待终态并落库。
 *
 * 取消优先：后台迟到产出不会把已取消的运行翻回完成。
 */
import { randomUUID } from 'node:crypto';

import {
	SECURITY_SCAN_RULES,
	buildSecurityScanPrompt,
	buildSecurityScanReport,
	parseSecurityReviewOutput,
} from './findingsCore';
import {
	isSecurityScanCancelled,
	putSecurityScanOperation,
	updateSecurityScanOperation,
} from './operationsCore';
import { buildSecurityScanSarif } from './sarifExportCore';
import {
	buildSecurityScanOperationSnapshot,
	registerSecurityScanEntry,
	securityScanNowIso,
	SCAN_PRODUCER,
	SCAN_PRODUCER_VERSION,
} from './scanWriteCore';
import { securityScanTargetBlockers } from './targetCore';
import type {
	SecurityScanStartResult,
	SecurityScanSubagentDispatchResult,
	SecurityScanSubagentWaitResult,
	SecurityScanTarget,
	SecurityScanToolDeps,
} from './types';

/** 取消终态落库（保留既有发现与报告） */
async function finalizeCancelled(input: {
	deps: SecurityScanToolDeps;
	operationId: string;
	scanId: string;
	target: SecurityScanTarget;
}): Promise<void> {
	const bundle = await input.deps.store.get(input.scanId);
	await registerSecurityScanEntry({
		deps: input.deps,
		scanId: input.scanId,
		status: 'cancelled',
		target: input.target,
		findings: bundle?.findings ?? [],
		...(bundle?.report !== undefined ? { report: bundle.report } : {}),
		...(bundle?.sarif !== undefined ? { sarif: bundle.sarif } : {}),
		...(bundle?.meta.coverage ? { coverage: bundle.meta.coverage } : {}),
		provenance: { cancelled: true },
	});
	updateSecurityScanOperation(input.operationId, 'cancelled');
}

/** 后台终态落库 */
async function finalizeScan(input: {
	deps: SecurityScanToolDeps;
	operationId: string;
	scanId: string;
	target: SecurityScanTarget;
	waited: SecurityScanSubagentWaitResult;
}): Promise<void> {
	const { deps, operationId, scanId, target } = input;
	const cancelled = isSecurityScanCancelled(operationId) || input.waited.status === 'stopped';
	if (cancelled) {
		await finalizeCancelled({ deps, operationId, scanId, target }).catch(() => undefined);
		return;
	}
	if (input.waited.status !== 'completed') {
		const error = input.waited.error ?? `子代理未完成（${input.waited.status}）`;
		await registerSecurityScanEntry({
			deps,
			scanId,
			status: 'failed',
			target,
			findings: [],
			provenance: { error },
		});
		updateSecurityScanOperation(operationId, 'failed', { error });
		return;
	}
	const parsed = parseSecurityReviewOutput(input.waited.output ?? '', scanId);
	if (!parsed.ok) {
		await registerSecurityScanEntry({
			deps,
			scanId,
			status: 'failed',
			target,
			findings: [],
			provenance: { error: parsed.error },
		});
		updateSecurityScanOperation(operationId, 'failed', { error: parsed.error });
		return;
	}
	const status = parsed.coverageSummary ? 'completed' : 'partial';
	await registerSecurityScanEntry({
		deps,
		scanId,
		status,
		target,
		findings: parsed.findings,
		report: buildSecurityScanReport({
			scanId,
			...(parsed.coverageSummary ? { coverageSummary: parsed.coverageSummary } : {}),
			findings: parsed.findings,
		}),
		sarif: buildSecurityScanSarif({
			repositoryRoot: deps.workspaceRoot,
			producer: SCAN_PRODUCER,
			producerVersion: SCAN_PRODUCER_VERSION,
			findings: parsed.findings,
		}),
		...(parsed.coverageSummary ? { provenance: { coverageSummary: parsed.coverageSummary } } : {}),
	});
	updateSecurityScanOperation(operationId, status, { findingCount: parsed.findings.length });
}

/** 登记启动失败 */
async function failStart(input: {
	deps: SecurityScanToolDeps;
	scanId: string;
	operationId: string;
	target: SecurityScanTarget;
	message: string;
}): Promise<SecurityScanStartResult> {
	updateSecurityScanOperation(input.operationId, 'failed', { error: input.message });
	await registerSecurityScanEntry({
		deps: input.deps,
		scanId: input.scanId,
		status: 'failed',
		target: input.target,
		findings: [],
		provenance: { error: input.message },
	});
	return {
		ok: false,
		scanId: input.scanId,
		operationId: input.operationId,
		error: input.message,
	};
}

/**
 * start：派发 security-reviewer 扫描并返回 scanId。
 * @param deps 工具依赖
 * @param request 目标与可选扫描 id
 * @returns 启动结果
 */
export async function startSecurityScan(
	deps: SecurityScanToolDeps,
	request: { target: SecurityScanTarget; scanId?: string },
): Promise<SecurityScanStartResult> {
	const blockers = securityScanTargetBlockers(request.target);
	if (!deps.workspaceRoot.trim()) blockers.push('缺少工作区根目录');
	if (blockers.length > 0) return { ok: false, error: blockers.join('；') };
	const at = securityScanNowIso(deps);
	const scanId = request.scanId?.trim() || `scan-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`;
	const operationId = `scanop-${randomUUID().slice(0, 8)}`;
	await registerSecurityScanEntry({ deps, scanId, status: 'running', target: request.target, findings: [] });
	putSecurityScanOperation(
		buildSecurityScanOperationSnapshot({ operationId, scanId, phase: 'running', at }),
	);
	let dispatched: SecurityScanSubagentDispatchResult;
	try {
		dispatched = await deps.dispatchSubagent({
			prompt: buildSecurityScanPrompt({
				workspaceRoot: deps.workspaceRoot,
				target: request.target,
				rules: SECURITY_SCAN_RULES,
			}),
			workspaceRoot: deps.workspaceRoot,
			subagentType: 'security-reviewer',
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return failStart({ deps, scanId, operationId, target: request.target, message });
	}
	if (!dispatched.ok || !dispatched.taskId) {
		return failStart({
			deps,
			scanId,
			operationId,
			target: request.target,
			message: dispatched.error ?? '子代理派发失败',
		});
	}
	const taskId = dispatched.taskId;
	updateSecurityScanOperation(operationId, 'running', { taskId });
	// info 后台等待：不阻塞工具返回，终态由 finalizeScan 落库
	void (async () => {
		try {
			const waited = await deps.waitSubagent(taskId);
			await finalizeScan({ deps, operationId, scanId, target: request.target, waited });
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			await registerSecurityScanEntry({
				deps,
				scanId,
				status: 'failed',
				target: request.target,
				findings: [],
				provenance: { error: message },
			});
			updateSecurityScanOperation(operationId, 'failed', { error: message });
		}
	})();
	return { ok: true, scanId, operationId };
}
