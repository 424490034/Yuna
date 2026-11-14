/**
 * 安全扫描操作核心：跨扫比较与保留扫描列举（不涉及 RPC 入参与文件守卫）。
 *
 * 口径：
 * - 扫描库根按工作区派生，不同项目互不可见；
 * - 比较要求后一次扫描已完成，未完成时返回可读错误而非抛出；
 * - 列举统计读取保留扫描明细，保留条目有界（默认 20）。
 */

import {
	getSecurityScanBundle,
	listSecurityScans,
	resolveSecurityScanRoot,
	type SecurityScanLevel,
} from '../../../aiRuntime/ide/chat/ideSecurityScanStoreCore';
import { compareSecurityScanFindings } from '../../../aiRuntime/ide/chat/security/comparisonCore';
import type {
	SecurityScanCompareResp,
	SecurityScanListResp,
	SecurityScanListStats,
} from './securityScanTypes';

/** 提取错误文本 */
function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** 扫描库作用域 */
export interface SecurityScanStoreScope {
	/** 扫描目标仓库根 */
	repositoryRoot: string;
	/** 扫描库基根（测试注入；生产缺省 userData/security） */
	baseRoot?: string;
}

/** 比较输入 */
export interface CompareSecurityScansInput extends SecurityScanStoreScope {
	/** 前一次扫描 id */
	beforeScanId?: string;
	/** 后一次扫描 id */
	afterScanId?: string;
}

/**
 * 比较最近两次（或指定两次）扫描。
 * @param input 扫描库作用域与可选扫描 id
 * @returns 比较结果或可读错误
 */
export async function compareSecurityScans(input: CompareSecurityScansInput): Promise<SecurityScanCompareResp> {
	try {
		const root = resolveSecurityScanRoot(input.repositoryRoot, input.baseRoot);
		const scans = await listSecurityScans(root);
		const afterMeta = input.afterScanId
			? scans.find((item) => item.id === input.afterScanId)
			: scans[0];
		const beforeMeta = input.beforeScanId
			? scans.find((item) => item.id === input.beforeScanId)
			: scans[1];
		if (!beforeMeta || !afterMeta) {
			return { ok: false, error: '至少需要两次已保留扫描才能比较' };
		}
		const before = await getSecurityScanBundle(beforeMeta.id, root);
		const after = await getSecurityScanBundle(afterMeta.id, root);
		if (!before || !after) {
			return { ok: false, error: '扫描明细缺失，无法比较' };
		}
		const afterStatus = after.meta.status ?? 'completed';
		if (afterStatus !== 'completed') {
			return {
				ok: false,
				error: `跨扫比较要求后一次扫描已完成（completed），当前状态：${afterStatus}`,
			};
		}
		const comparison = compareSecurityScanFindings({
			before: before.findings,
			after: after.findings,
		});
		return { ok: true, before: before.meta, after: after.meta, comparison };
	} catch (error) {
		return { ok: false, error: `跨扫比较失败：${errorMessage(error)}` };
	}
}

/** 严重级初始计数 */
function emptySeverityCounts(): Record<SecurityScanLevel, number> {
	return { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
}

/**
 * 列举保留扫描并汇总统计。
 * @param input 扫描库作用域
 * @returns 扫描元数据列表与汇总统计
 */
export async function listSecurityScansWithStats(input: SecurityScanStoreScope): Promise<SecurityScanListResp> {
	try {
		const root = resolveSecurityScanRoot(input.repositoryRoot, input.baseRoot);
		const scans = await listSecurityScans(root);
		const severityCounts = emptySeverityCounts();
		const producers = new Set<string>();
		let totalFindingCount = 0;
		for (const meta of scans) {
			totalFindingCount += meta.findingCount;
			if (meta.producer) {
				producers.add(meta.producer);
			}
			const bundle = await getSecurityScanBundle(meta.id, root);
			for (const finding of bundle?.findings ?? []) {
				if (Object.prototype.hasOwnProperty.call(severityCounts, finding.severity)) {
					severityCounts[finding.severity] += 1;
				}
			}
		}
		const stats: SecurityScanListStats = {
			scanCount: scans.length,
			totalFindingCount,
			severityCounts,
			producers: [...producers].sort((left, right) => left.localeCompare(right)),
			latest: scans[0] ?? null,
		};
		return { ok: true, scans, stats };
	} catch (error) {
		return { ok: false, error: `列举扫描失败：${errorMessage(error)}` };
	}
}
