/**
 * 安全扫描前置检查：返回目标范围、已有扫描与可用规则，不启动模型。
 */
import { SECURITY_SCAN_RULES } from './findingsCore';
import {
	normalizeSecurityScanTarget,
	securityScanTargetBlockers,
} from './targetCore';
import type {
	SecurityScanPreflight,
	SecurityScanTarget,
	SecurityScanToolDeps,
} from './types';

/**
 * 构造前置条件快照。
 * @param deps 工具依赖
 * @param target 目标（缺省仓库全量）
 * @returns 前置条件快照
 */
export async function buildSecurityScanPreflight(
	deps: SecurityScanToolDeps,
	target: SecurityScanTarget = normalizeSecurityScanTarget({}),
): Promise<SecurityScanPreflight> {
	const blockers = securityScanTargetBlockers(target);
	if (!deps.workspaceRoot.trim()) blockers.push('缺少工作区根目录');
	const agentAvailable = typeof deps.dispatchSubagent === 'function';
	if (!agentAvailable) blockers.push('子代理派发通道不可用');
	let existingScans: SecurityScanPreflight['existingScans'] = [];
	try {
		const scans = await deps.store.list();
		existingScans = scans.slice(0, 10).map((meta) => ({
			id: meta.id,
			status: meta.status ?? 'completed',
			findingCount: meta.findingCount,
			createdAt: meta.createdAt,
		}));
	} catch {
		// info 存储不可读按无历史记录处理，不阻断前置检查
	}
	return {
		workspaceRoot: deps.workspaceRoot,
		ready: blockers.length === 0,
		blockers,
		target,
		existingScans,
		rules: SECURITY_SCAN_RULES,
		agent: { name: 'security-reviewer', available: agentAvailable },
	};
}
