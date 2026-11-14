/**
 * 扫描写入核心：登记扫描元数据与发现，构造运行快照。
 */
import type {
	SecurityScanCoverage,
	SecurityScanFinding,
	SecurityScanMeta,
} from '../ideSecurityScanStoreCore';
import { describeSecurityScanTarget } from './findingsCore';
import { buildSecurityScanCoverage } from './targetCore';
import type {
	SecurityScanOperationSnapshot,
	SecurityScanTarget,
	SecurityScanToolDeps,
} from './types';

/** 扫描产出方名称 */
export const SCAN_PRODUCER = 'yuna-security-scan';

/** 扫描产出方版本 */
export const SCAN_PRODUCER_VERSION = '1.0.0';

/**
 * 当前 ISO 时间。
 * @param deps 工具依赖
 * @returns ISO 时间串
 */
export function securityScanNowIso(deps: SecurityScanToolDeps): string {
	return (deps.now?.() ?? new Date()).toISOString();
}

/**
 * 构造运行快照。
 * @param input 运行 id、扫描 id、阶段与时间
 * @returns 运行快照
 */
export function buildSecurityScanOperationSnapshot(input: {
	operationId: string;
	scanId: string;
	phase: SecurityScanOperationSnapshot['phase'];
	at: string;
	taskId?: string;
}): SecurityScanOperationSnapshot {
	return {
		operationId: input.operationId,
		scanId: input.scanId,
		phase: input.phase,
		createdAt: input.at,
		updatedAt: input.at,
		findingCount: 0,
		...(input.taskId ? { taskId: input.taskId } : {}),
	};
}

/**
 * 登记扫描（统一补齐产出方、目标与覆盖率）。
 * @param input 登记内容
 */
export async function registerSecurityScanEntry(input: {
	deps: SecurityScanToolDeps;
	scanId: string;
	status: SecurityScanMeta['status'];
	target: SecurityScanTarget;
	findings: SecurityScanFinding[];
	report?: string;
	sarif?: unknown;
	provenance?: Record<string, unknown>;
	coverage?: SecurityScanCoverage;
}): Promise<void> {
	await input.deps.store.register({
		id: input.scanId,
		producer: SCAN_PRODUCER,
		producerVersion: SCAN_PRODUCER_VERSION,
		status: input.status,
		repositoryRoot: input.deps.workspaceRoot,
		coverage: input.coverage ?? buildSecurityScanCoverage(input.target),
		...(input.report !== undefined ? { report: input.report } : {}),
		...(input.sarif !== undefined ? { sarif: input.sarif } : {}),
		provenance: {
			agent: 'security-reviewer',
			target: describeSecurityScanTarget(input.target),
			...(input.provenance ?? {}),
		},
		findings: input.findings,
	});
}
