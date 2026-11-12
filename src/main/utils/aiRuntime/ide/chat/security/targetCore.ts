/**
 * 扫描目标核心：归一化、前置校验与覆盖率构造。
 */
import type { SecurityScanCoverage } from '../ideSecurityScanStoreCore';
import type { SecurityScanTarget } from './types';

/** 归一化路径列表（去空白、去重） */
export function normalizeSecurityScanPaths(paths: readonly string[] | undefined): string[] {
	return [...new Set((paths ?? []).map((item) => item.trim()).filter(Boolean))];
}

/**
 * 归一化扫描目标。
 * @param input 原始目标字段
 * @returns 规范化目标
 */
export function normalizeSecurityScanTarget(input: {
	kind?: SecurityScanTarget['kind'];
	includePaths?: readonly string[];
	excludePaths?: readonly string[];
	baseRevision?: string;
	headRevision?: string;
}): SecurityScanTarget {
	return {
		kind: input.kind ?? 'repository',
		includePaths: normalizeSecurityScanPaths(input.includePaths),
		excludePaths: normalizeSecurityScanPaths(input.excludePaths),
		...(input.baseRevision?.trim() ? { baseRevision: input.baseRevision.trim() } : {}),
		...(input.headRevision?.trim() ? { headRevision: input.headRevision.trim() } : {}),
	};
}

/**
 * 目标前置校验。
 * @param target 扫描目标
 * @returns 阻断原因（空数组表示可用）
 */
export function securityScanTargetBlockers(target: SecurityScanTarget): string[] {
	const blockers: string[] = [];
	if (target.kind === 'scoped_path' && target.includePaths.length === 0) {
		blockers.push('scoped_path 扫描至少需要一个 include_paths');
	}
	if (target.kind === 'ref_diff' && (!target.baseRevision || !target.headRevision)) {
		blockers.push('ref_diff 扫描需要 base_revision 与 head_revision');
	}
	return blockers;
}

/**
 * 构造扫描覆盖率。
 * @param target 扫描目标
 * @returns 覆盖率
 */
export function buildSecurityScanCoverage(target: SecurityScanTarget): SecurityScanCoverage {
	return {
		completeness: target.kind === 'repository' ? 'full-repo' : target.kind,
		targetKind: target.kind,
	};
}
