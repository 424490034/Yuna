/**
 * 扫描库有界保留：按创建时间只保留最近 N 次扫描，裁剪最旧条目与明细文件。
 *
 * 口径：
 * - 仅裁剪项目隔离根内扫描，不触碰仓库工作区。
 * - 裁剪失败降级为告警，不阻断新扫描入库。
 * - 全程本地文件操作，不上传外部服务。
 */
import {
	deleteSecurityScans,
	listSecurityScans,
} from '../ideSecurityScanStoreCore';

/** 裁剪输入 */
export interface SecurityScanRetentionInput {
	/** 项目隔离扫描库根 */
	root: string;
	/** 保留条数上限 */
	maxScans: number;
}

/** 裁剪结果 */
export interface SecurityScanRetentionOutcome {
	/** 是否成功完成裁剪 */
	ok: boolean;
	/** 被删除扫描 id */
	removedIds: string[];
	/** 降级告警 */
	warnings: string[];
}

/** 提取错误文本 */
function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * 裁剪超出上限的最旧扫描。
 * @param input 扫描库根与保留上限
 * @returns 删除结果与告警
 */
export async function pruneSecurityScans(
	input: SecurityScanRetentionInput,
): Promise<SecurityScanRetentionOutcome> {
	try {
		const limit = Number.isFinite(input.maxScans) ? Math.max(0, Math.floor(input.maxScans)) : 0;
		const scans = await listSecurityScans(input.root);
		if (scans.length <= limit) {
			return { ok: true, removedIds: [], warnings: [] };
		}
		const removedIds = scans.slice(limit).map((scan) => scan.id);
		await deleteSecurityScans(removedIds, input.root);
		return { ok: true, removedIds, warnings: [] };
	} catch (error) {
		return { ok: false, removedIds: [], warnings: [`扫描库裁剪失败：${errorMessage(error)}`] };
	}
}
