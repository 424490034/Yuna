/**
 * 安全扫描终态落库：取消、失败与完成三路收敛。
 *
 * 取消优先：后台迟到产出不会把已取消或已超时的运行翻回完成。
 */
import { buildSecurityScanReport, parseSecurityReviewOutput } from './findingsCore';
import { isSecurityScanCancelled, updateSecurityScanOperation } from './operationsCore';
import { buildSecurityScanSarif } from './sarifExportCore';
import {
	registerSecurityScanEntry,
	SCAN_PRODUCER,
	SCAN_PRODUCER_VERSION,
} from './scanWriteCore';
import { filterSecurityScanFindingsByScope } from './scopeCore';
import type {
	SecurityScanSubagentWaitResult,
	SecurityScanTarget,
	SecurityScanToolDeps,
} from './types';

/**
 * 取消终态落库（保留既有发现与报告）。
 * @param input 依赖、运行 id、扫描 id 与目标
 */
export async function finalizeSecurityScanCancelled(input: {
	deps: SecurityScanToolDeps;
	operationId: string;
	scanId: string;
	target: SecurityScanTarget;
}): Promise<void> {
	const bundle = await input.deps.store.get(input.scanId).catch(() => null);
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

/**
 * 失败终态落库。
 * @param input 依赖、运行 id、扫描 id、目标与失败原因
 */
export async function finalizeSecurityScanFailed(input: {
	deps: SecurityScanToolDeps;
	operationId: string;
	scanId: string;
	target: SecurityScanTarget;
	message: string;
}): Promise<void> {
	await registerSecurityScanEntry({
		deps: input.deps,
		scanId: input.scanId,
		status: 'failed',
		target: input.target,
		findings: [],
		provenance: { error: input.message },
	});
	// info 持久化完成后再切失败态：外部观察到 failed 时存储状态已可读
	updateSecurityScanOperation(input.operationId, 'failed', { error: input.message });
}

/**
 * 等待终态落库（完成/部分完成/失败/取消）。
 * @param input 依赖、运行 id、扫描 id、目标与等待结论
 */
export async function finalizeSecurityScan(input: {
	deps: SecurityScanToolDeps;
	operationId: string;
	scanId: string;
	target: SecurityScanTarget;
	waited: SecurityScanSubagentWaitResult;
}): Promise<void> {
	const { deps, operationId, scanId, target } = input;
	const cancelled = isSecurityScanCancelled(operationId) || input.waited.status === 'stopped';
	if (cancelled) {
		await finalizeSecurityScanCancelled({ deps, operationId, scanId, target }).catch(() => undefined);
		return;
	}
	if (input.waited.status !== 'completed') {
		const error = input.waited.error ?? `子代理未完成（${input.waited.status}）`;
		await finalizeSecurityScanFailed({ deps, operationId, scanId, target, message: error });
		return;
	}
	const parsed = parseSecurityReviewOutput(input.waited.output ?? '', scanId);
	if (!parsed.ok) {
		await finalizeSecurityScanFailed({
			deps,
			operationId,
			scanId,
			target,
			message: parsed.error ?? '子代理输出解析失败',
		});
		return;
	}
	const scoped = filterSecurityScanFindingsByScope(target, parsed.findings, deps.workspaceRoot);
	const findings = scoped.findings;
	const status = parsed.coverageSummary ? 'completed' : 'partial';
	await registerSecurityScanEntry({
		deps,
		scanId,
		status,
		target,
		findings,
		report: buildSecurityScanReport({
			scanId,
			...(parsed.coverageSummary ? { coverageSummary: parsed.coverageSummary } : {}),
			findings,
		}),
		sarif: buildSecurityScanSarif({
			repositoryRoot: deps.workspaceRoot,
			producer: SCAN_PRODUCER,
			producerVersion: SCAN_PRODUCER_VERSION,
			findings,
		}),
		...(parsed.coverageSummary || scoped.droppedPaths.length > 0
			? {
					provenance: {
						...(parsed.coverageSummary ? { coverageSummary: parsed.coverageSummary } : {}),
						...(scoped.droppedPaths.length > 0
							? { outOfScopeDropped: scoped.droppedPaths.length }
							: {}),
					},
				}
			: {}),
	});
	updateSecurityScanOperation(operationId, status, { findingCount: findings.length });
}
