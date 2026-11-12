/**
 * 安全扫描范围核心：任务书约束、路径归属判断与越界发现过滤。
 */
import type { SecurityScanFinding } from '../ideSecurityScanStoreCore';
import type { SecurityScanTarget } from './types';

/**
 * 归一化扫描路径（统一分隔符、去前导 ./ 与尾斜杠、小写）。
 * @param raw 原始路径
 * @returns 归一化路径
 */
export function normalizeSecurityScanPath(raw: string): string {
	return raw
		.trim()
		.replace(/\\/g, '/')
		.replace(/^\.\//, '')
		.replace(/\/+$/, '')
		.toLowerCase();
}

/** 判断文件路径是否位于给定目录/路径内 */
function pathWithin(filePath: string, scopePath: string): boolean {
	const file = normalizeSecurityScanPath(filePath);
	const scope = normalizeSecurityScanPath(scopePath);
	if (!scope) return true;
	return file === scope || file.startsWith(`${scope}/`);
}

/** 绝对路径转为工作区相对路径（不在工作区内时原样返回） */
function relativeToWorkspace(filePath: string, workspaceRoot?: string): string {
	if (!workspaceRoot) return filePath;
	const file = normalizeSecurityScanPath(filePath);
	const root = normalizeSecurityScanPath(workspaceRoot);
	if (!root) return filePath;
	return file.startsWith(`${root}/`) ? file.slice(root.length + 1) : filePath;
}

/**
 * 判断文件是否在扫描范围内（排除优先于包含；无包含路径时视为全仓库）。
 * @param target 扫描目标
 * @param filePath 待判断文件路径
 * @param workspaceRoot 工作区根（用于归一到相对路径）
 * @returns 是否允许
 */
export function isSecurityScanPathInScope(
	target: SecurityScanTarget,
	filePath: string,
	workspaceRoot?: string,
): boolean {
	const relativePath = relativeToWorkspace(filePath, workspaceRoot);
	if (target.excludePaths.some((path) => pathWithin(relativePath, path))) return false;
	if (target.includePaths.length === 0) return true;
	return target.includePaths.some((path) => pathWithin(relativePath, path));
}

/**
 * 构造任务书中的强制范围约束文案。
 * @param target 扫描目标
 * @returns 约束文案
 */
export function buildSecurityScanScopeConstraint(target: SecurityScanTarget): string {
	if (target.kind === 'ref_diff' && target.baseRevision && target.headRevision) {
		return `仅允许读取并报告 ${target.baseRevision}..${target.headRevision} 变更涉及的范围内文件。`;
	}
	const include = target.includePaths.length > 0 ? target.includePaths.join(', ') : '整个工作区';
	const exclude = target.excludePaths.length > 0 ? `；禁止路径：${target.excludePaths.join(', ')}` : '';
	return `仅允许读取并报告以下路径内的文件：${include}${exclude}。`;
}

/**
 * 过滤越界发现（保留范围内条目并返回被丢弃路径）。
 * @param target 扫描目标
 * @param findings 子代理输出发现
 * @param workspaceRoot 工作区根（用于归一到相对路径）
 * @returns 保留发现与被丢弃路径
 */
export function filterSecurityScanFindingsByScope(
	target: SecurityScanTarget,
	findings: readonly SecurityScanFinding[],
	workspaceRoot?: string,
): { findings: SecurityScanFinding[]; droppedPaths: string[] } {
	const kept: SecurityScanFinding[] = [];
	const droppedPaths: string[] = [];
	for (const finding of findings) {
		const filePath = finding.locations[0]?.path ?? '';
		if (filePath && !isSecurityScanPathInScope(target, filePath, workspaceRoot)) {
			droppedPaths.push(filePath);
			continue;
		}
		kept.push(finding);
	}
	return { findings: kept, droppedPaths };
}
