/**
 * 安全扫描进度类型：供运行表、等待回调与 status 出参共用。
 */

/** 子代理运行进度（等待期间的中间态） */
export interface SecurityScanSubagentProgress {
	/** 已耗时（毫秒） */
	elapsedMs: number;
	/** 最近产出摘要（已截断） */
	lastOutput?: string;
	/** 完成度自评（0-100） */
	completionPercent?: number;
}

/** 运行进度快照（写入运行表并经 status 返回） */
export interface SecurityScanProgress extends SecurityScanSubagentProgress {
	/** 最近更新时间 */
	updatedAt: string;
}
