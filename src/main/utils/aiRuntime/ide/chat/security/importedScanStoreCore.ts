/**
 * 导入扫描私有入库：把 SARIF 规范化发现写入项目隔离扫描库，并执行有界保留。
 *
 * 口径：
 * - 存储根按工作区派生，不同项目互不可见。
 * - 写入失败或解析失败降级为失败结果/告警，不向调用方抛出。
 * - 只做本地文件持久化，不上传外部服务。
 */
import type { SecurityScanRegistration } from '../ideSecurityScanStoreCore';
import { registerSecurityScan, resolveSecurityScanRoot } from '../ideSecurityScanStoreCore';
import { pruneSecurityScans } from './securityScanRetentionCore';
import type { SarifImportOutcome } from './sarifImportCore';

/** 默认扫描保留上限 */
export const DEFAULT_IMPORTED_SCAN_RETENTION = 20;

/** 入库结果 */
export interface StoreImportedSarifOutcome {
	/** 是否成功写入 */
	ok: boolean;
	/** 写入的扫描 id */
	scanId?: string;
	/** 写入发现条数 */
	findingCount: number;
	/** 因裁剪删除的旧扫描 id */
	removedScanIds: string[];
	/** 降级告警 */
	warnings: string[];
	/** 失败原因 */
	error?: string;
}

/** 提取错误文本 */
function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * 构造导入扫描登记输入。
 * @param input 仓库根、导入结果与可选 id/时间
 * @returns 登记输入
 */
export function buildImportedScanRegistration(input: {
	repositoryRoot: string;
	outcome: SarifImportOutcome;
	scanId?: string;
	createdAt?: string;
}): SecurityScanRegistration {
	return {
		id: input.scanId ?? `sarif-import-${Date.now()}`,
		producer: input.outcome.producer.name,
		...(input.outcome.producer.version ? { producerVersion: input.outcome.producer.version } : {}),
		...(input.createdAt ? { createdAt: input.createdAt } : {}),
		status: 'completed',
		repositoryRoot: input.repositoryRoot,
		coverage: {
			completeness: 'imported',
			documentCount: input.outcome.documentCount,
			skippedDocumentCount: input.outcome.skippedDocumentCount,
			duplicateCount: input.outcome.duplicateCount,
		},
		provenance: {
			source: 'sarif-import',
			errors: [...input.outcome.errors],
		},
		findings: input.outcome.findings,
		...(input.outcome.report !== undefined ? { report: input.outcome.report } : {}),
		...(input.outcome.sarif !== undefined ? { sarif: input.outcome.sarif } : {}),
	};
}

/**
 * 将导入结果写入项目隔离扫描库并裁剪旧扫描。
 * @param input 仓库根、导入结果、可选基根/id/时间/保留上限
 * @returns 入库结果与告警
 */
export async function storeImportedSarif(input: {
	repositoryRoot: string;
	outcome: SarifImportOutcome;
	baseRoot?: string;
	scanId?: string;
	createdAt?: string;
	maxScans?: number;
}): Promise<StoreImportedSarifOutcome> {
	if (!input.outcome.ok) {
		return {
			ok: false,
			findingCount: 0,
			removedScanIds: [],
			warnings: [...input.outcome.errors],
			error: 'SARIF 解析失败',
		};
	}
	const root = resolveSecurityScanRoot(input.repositoryRoot, input.baseRoot);
	try {
		const meta = await registerSecurityScan(
			buildImportedScanRegistration({
				repositoryRoot: input.repositoryRoot,
				outcome: input.outcome,
				...(input.scanId ? { scanId: input.scanId } : {}),
				...(input.createdAt ? { createdAt: input.createdAt } : {}),
			}),
			root,
		);
		const retention = await pruneSecurityScans({
			root,
			maxScans: input.maxScans ?? DEFAULT_IMPORTED_SCAN_RETENTION,
		});
		return {
			ok: true,
			scanId: meta.id,
			findingCount: meta.findingCount,
			removedScanIds: retention.removedIds,
			warnings: retention.warnings,
		};
	} catch (error) {
		return {
			ok: false,
			findingCount: 0,
			removedScanIds: [],
			warnings: [],
			error: `导入扫描写入失败：${errorMessage(error)}`,
		};
	}
}
