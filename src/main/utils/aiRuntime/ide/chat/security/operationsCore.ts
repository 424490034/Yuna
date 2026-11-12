/**
 * 安全扫描运行表：进程内 operationId → 运行快照，外加取消标记。
 *
 * 运行表只承载实时状态；持久状态与发现明细由扫描存储负责。
 */
import type { SecurityScanOperationPhase, SecurityScanOperationSnapshot } from './types';

/** 进程内运行表 */
const operations = new Map<string, SecurityScanOperationSnapshot>();

/** 已请求取消的 operationId 集合 */
const cancelledOperations = new Set<string>();

/**
 * 写入运行快照（同 operationId 覆盖）。
 * @param snapshot 运行快照
 * @returns 写入后的浅拷贝
 */
export function putSecurityScanOperation(
	snapshot: SecurityScanOperationSnapshot,
): SecurityScanOperationSnapshot {
	operations.set(snapshot.operationId, snapshot);
	return { ...snapshot };
}

/**
 * 读取运行快照。
 * @param operationId 运行 id
 * @returns 快照；未知返回 null
 */
export function getSecurityScanOperation(
	operationId: string,
): SecurityScanOperationSnapshot | null {
	const snapshot = operations.get(operationId);
	return snapshot ? { ...snapshot } : null;
}

/**
 * 按扫描 id 查找最近一次运行。
 * @param scanId 扫描 id
 * @returns 快照；未知返回 null
 */
export function findSecurityScanOperationByScan(
	scanId: string,
): SecurityScanOperationSnapshot | null {
	let matched: SecurityScanOperationSnapshot | null = null;
	for (const snapshot of operations.values()) {
		if (snapshot.scanId !== scanId) continue;
		if (!matched || snapshot.updatedAt > matched.updatedAt) matched = snapshot;
	}
	return matched ? { ...matched } : null;
}

/**
 * 更新运行阶段。
 * @param operationId 运行 id
 * @param phase 新阶段
 * @param extra 附加字段
 * @returns 更新后的快照；未知返回 null
 */
export function updateSecurityScanOperation(
	operationId: string,
	phase: SecurityScanOperationPhase,
	extra?: Partial<Pick<SecurityScanOperationSnapshot, 'findingCount' | 'error' | 'taskId' | 'progress'>>,
): SecurityScanOperationSnapshot | null {
	const current = operations.get(operationId);
	if (!current) return null;
	const updated: SecurityScanOperationSnapshot = {
		...current,
		phase,
		updatedAt: new Date().toISOString(),
		...(extra?.findingCount !== undefined ? { findingCount: extra.findingCount } : {}),
		...(extra?.taskId ? { taskId: extra.taskId } : {}),
		...(extra?.error ? { error: extra.error } : {}),
		...(extra?.progress ? { progress: extra.progress } : {}),
	};
	operations.set(operationId, updated);
	return { ...updated };
}

/**
 * 标记运行已请求取消。
 * @param operationId 运行 id
 */
export function markSecurityScanCancelled(operationId: string): void {
	cancelledOperations.add(operationId);
}

/**
 * 判断运行是否已请求取消。
 * @param operationId 运行 id
 * @returns 已请求取消时 true
 */
export function isSecurityScanCancelled(operationId: string): boolean {
	return cancelledOperations.has(operationId);
}

/** 清空运行表与取消标记（单测隔离） */
export function resetSecurityScanOperations(): void {
	operations.clear();
	cancelledOperations.clear();
}
