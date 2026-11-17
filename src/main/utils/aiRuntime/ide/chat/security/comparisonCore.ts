/**
 * 跨扫差异比较：按指纹稳定匹配两次扫描，归类新增 / 已修复 / 持续。
 *
 * 口径：
 * - 指纹是唯一匹配依据，不看数组顺序与下标。
 * - 同指纹重复条目只计一次，避免同扫内重复结果放大差异。
 * - after 扫描未完成时拒绝比较，防止把未扫到的旧发现误判为已修复。
 */
import type { SecurityScanBundle, SecurityScanFinding } from '../ideSecurityScanStoreCore';

/** 持续发现配对（两扫同指纹） */
export interface SecurityScanPersistentFinding {
	/** 前一次扫描发现 */
	before: SecurityScanFinding;
	/** 后一次扫描发现 */
	after: SecurityScanFinding;
}

/** 跨扫比较结果 */
export interface SecurityScanComparisonResult {
	/** 新增发现（after 独有） */
	introduced: SecurityScanFinding[];
	/** 已修复发现（before 独有） */
	resolved: SecurityScanFinding[];
	/** 持续发现（两扫共有） */
	persistent: SecurityScanPersistentFinding[];
	/** 前一次扫描原始条数 */
	beforeCount: number;
	/** 后一次扫描原始条数 */
	afterCount: number;
}

/** 按指纹建索引（同指纹保留首个） */
function indexByFingerprint(findings: readonly SecurityScanFinding[]): Map<string, SecurityScanFinding> {
	const index = new Map<string, SecurityScanFinding>();
	for (const finding of findings) {
		if (!index.has(finding.fingerprint)) {
			index.set(finding.fingerprint, finding);
		}
	}
	return index;
}

/** 按指纹排序（保证报告稳定） */
function sortByFingerprint(findings: SecurityScanFinding[]): SecurityScanFinding[] {
	return findings.sort((left, right) => left.fingerprint.localeCompare(right.fingerprint));
}

/**
 * 比较两组发现的差异。
 * @param input 前一次与后一次发现列表
 * @returns 新增 / 已修复 / 持续
 */
export function compareSecurityScanFindings(input: {
	before: readonly SecurityScanFinding[];
	after: readonly SecurityScanFinding[];
}): SecurityScanComparisonResult {
	const beforeIndex = indexByFingerprint(input.before);
	const afterIndex = indexByFingerprint(input.after);
	const introduced = sortByFingerprint(
		[...afterIndex.values()].filter((finding) => !beforeIndex.has(finding.fingerprint)),
	);
	const resolved = sortByFingerprint(
		[...beforeIndex.values()].filter((finding) => !afterIndex.has(finding.fingerprint)),
	);
	const persistent: SecurityScanPersistentFinding[] = [];
	for (const after of [...afterIndex.values()].sort((left, right) =>
		left.fingerprint.localeCompare(right.fingerprint),
	)) {
		const before = beforeIndex.get(after.fingerprint);
		if (before) {
			persistent.push({ before, after });
		}
	}
	return {
		introduced,
		resolved,
		persistent,
		beforeCount: input.before.length,
		afterCount: input.after.length,
	};
}

/**
 * 比较两个扫描包（after 必须已完成）。
 * @param input 前一次与后一次扫描包
 * @returns 新增 / 已修复 / 持续
 */
export function compareSecurityScanBundles(input: {
	before: SecurityScanBundle;
	after: SecurityScanBundle;
}): SecurityScanComparisonResult {
	if (input.after.meta.status !== 'completed') {
		throw new Error(`跨扫比较要求 after 扫描已完成（completed），当前状态：${input.after.meta.status}`);
	}
	return compareSecurityScanFindings({ before: input.before.findings, after: input.after.findings });
}
