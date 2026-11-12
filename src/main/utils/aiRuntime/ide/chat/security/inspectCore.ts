/**
 * 安全扫描查询与处置：status / cancel / validate。
 */
import type {
	SecurityScanBundle,
	SecurityScanFinding,
	SecurityScanLevel,
} from '../ideSecurityScanStoreCore';
import {
	findSecurityScanOperationByScan,
	getSecurityScanOperation,
	markSecurityScanCancelled,
	updateSecurityScanOperation,
} from './operationsCore';
import type {
	SecurityScanCancelResult,
	SecurityScanDisposition,
	SecurityScanFindingSummary,
	SecurityScanStatusSnapshot,
	SecurityScanToolDeps,
	SecurityScanValidateResult,
} from './types';

/** 严重级顺序（摘要排序） */
const SEVERITY_ORDER: readonly SecurityScanLevel[] = ['critical', 'high', 'medium', 'low', 'info'];

/** 构造发现摘要 */
function buildFindingSummary(
	findings: readonly SecurityScanFinding[],
): SecurityScanStatusSnapshot['findings'] {
	const bySeverity: Record<SecurityScanLevel, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
	for (const finding of findings) bySeverity[finding.severity] += 1;
	const top: SecurityScanFindingSummary[] = [...findings]
		.sort((left, right) => SEVERITY_ORDER.indexOf(left.severity) - SEVERITY_ORDER.indexOf(right.severity))
		.slice(0, 10)
		.map((finding) => ({
			id: finding.id,
			severity: finding.severity,
			title: finding.title,
			...(finding.disposition ? { disposition: finding.disposition } : {}),
		}));
	return { total: findings.length, bySeverity, top };
}

/**
 * status：按 scanId / operationId / 最新记录返回状态与发现摘要。
 * @param deps 工具依赖
 * @param query 查询条件
 * @returns 状态快照；无记录返回 null
 */
export async function getSecurityScanStatus(
	deps: SecurityScanToolDeps,
	query: { scanId?: string; operationId?: string },
): Promise<SecurityScanStatusSnapshot | null> {
	const operation = query.operationId
		? getSecurityScanOperation(query.operationId)
		: query.scanId
			? findSecurityScanOperationByScan(query.scanId)
			: null;
	let bundle: SecurityScanBundle | null = null;
	if (query.scanId) {
		bundle = await deps.store.get(query.scanId);
	} else if (operation) {
		bundle = await deps.store.get(operation.scanId);
	} else {
		const latest = (await deps.store.list())[0];
		if (latest) bundle = await deps.store.get(latest.id);
	}
	if (!bundle) return null;
	const meta = bundle.meta;
	return {
		...(operation ? { operation } : {}),
		...(operation?.progress ? { progress: operation.progress } : {}),
		scan: {
			id: meta.id,
			status: meta.status ?? 'completed',
			findingCount: meta.findingCount,
			createdAt: meta.createdAt,
			producer: meta.producer,
		},
		findings: buildFindingSummary(bundle.findings),
	};
}

/**
 * cancel：中止运行中的扫描并落取消状态。
 * @param deps 工具依赖
 * @param query 查询条件
 * @returns 取消结果
 */
export async function cancelSecurityScan(
	deps: SecurityScanToolDeps,
	query: { scanId?: string; operationId?: string },
): Promise<SecurityScanCancelResult> {
	const operation = query.operationId
		? getSecurityScanOperation(query.operationId)
		: query.scanId
			? findSecurityScanOperationByScan(query.scanId)
			: null;
	if (!operation) return { cancelled: false, error: '未找到可取消的扫描运行' };
	if (operation.phase !== 'queued' && operation.phase !== 'running') {
		return { cancelled: false, operation };
	}
	markSecurityScanCancelled(operation.operationId);
	if (operation.taskId && deps.stopSubagent) {
		await deps.stopSubagent(operation.taskId).catch(() => false);
	}
	const updated = updateSecurityScanOperation(operation.operationId, 'cancelled');
	const bundle = await deps.store.get(operation.scanId).catch(() => null);
	if (bundle) {
		await deps.store
			.register({
				id: bundle.meta.id,
				producer: bundle.meta.producer,
				status: 'cancelled',
				createdAt: bundle.meta.createdAt,
				...(bundle.meta.producerVersion ? { producerVersion: bundle.meta.producerVersion } : {}),
				...(bundle.meta.repositoryRoot ? { repositoryRoot: bundle.meta.repositoryRoot } : {}),
				...(bundle.meta.coverage ? { coverage: bundle.meta.coverage } : {}),
				...(bundle.meta.provenance ? { provenance: bundle.meta.provenance } : {}),
				...(bundle.report !== undefined ? { report: bundle.report } : {}),
				...(bundle.sarif !== undefined ? { sarif: bundle.sarif } : {}),
				findings: bundle.findings,
			})
			.catch(() => undefined);
	}
	return { cancelled: true, ...(updated ? { operation: updated } : {}) };
}

/**
 * validate：更新单条发现的处置结论并写回存储。
 * @param deps 工具依赖
 * @param input 扫描 id、发现 id 与处置结论
 * @returns 校验结果
 */
export async function validateSecurityScanFinding(
	deps: SecurityScanToolDeps,
	input: { scanId: string; findingId: string; disposition: SecurityScanDisposition },
): Promise<SecurityScanValidateResult> {
	const scanId = input.scanId.trim();
	const findingId = input.findingId.trim();
	if (!scanId || !findingId) return { ok: false, error: 'scan_id 与 finding_id 必填' };
	const bundle = await deps.store.get(scanId);
	if (!bundle) return { ok: false, error: `未找到扫描：${scanId}` };
	const index = bundle.findings.findIndex((finding) => finding.id === findingId);
	if (index < 0) return { ok: false, error: `未找到发现：${findingId}` };
	const updated: SecurityScanFinding = { ...bundle.findings[index], disposition: input.disposition };
	const findings = bundle.findings.map((finding, itemIndex) => (itemIndex === index ? updated : finding));
	const meta = bundle.meta;
	await deps.store.register({
		id: meta.id,
		producer: meta.producer,
		status: meta.status ?? 'completed',
		createdAt: meta.createdAt,
		...(meta.producerVersion ? { producerVersion: meta.producerVersion } : {}),
		...(meta.repositoryRoot ? { repositoryRoot: meta.repositoryRoot } : {}),
		...(meta.coverage ? { coverage: meta.coverage } : {}),
		...(meta.provenance ? { provenance: meta.provenance } : {}),
		...(bundle.report !== undefined ? { report: bundle.report } : {}),
		...(bundle.sarif !== undefined ? { sarif: bundle.sarif } : {}),
		findings,
	});
	return { ok: true, finding: updated };
}
