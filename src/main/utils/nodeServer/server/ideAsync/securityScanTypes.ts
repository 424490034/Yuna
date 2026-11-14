/**
 * 安全扫描 RPC 类型：SARIF 导入 / 跨扫比较 / 保留扫描列举的请求与响应形状。
 */

import type {
	SecurityScanLevel,
	SecurityScanMeta,
} from '../../../aiRuntime/ide/chat/ideSecurityScanStoreCore';
import type { SecurityScanComparisonResult } from '../../../aiRuntime/ide/chat/security/comparisonCore';

/** RPC 公共作用域字段 */
export interface SecurityScanRpcScope {
	/** 调用方窗口标识（按窗口解析工作区根） */
	yunaWinId?: string;
	/** 显式工作区根（须与已登记窗口根一致；无登记时作为受控根） */
	workspaceRoot?: string;
	/** 额外受控目录（导入文件可落入其中） */
	allowedRoots?: readonly string[];
}

/** SARIF 导入请求 */
export interface SecurityScanImportReq extends SecurityScanRpcScope {
	/** 一个或多个 SARIF 文件路径（绝对路径或工作区相对路径） */
	filePaths?: readonly string[];
	/** 扫描 id（缺省按时间生成） */
	scanId?: string;
	/** 扫描创建时间 ISO 文本（缺省当前时刻） */
	createdAt?: string;
	/** 保留扫描上限（缺省 20） */
	maxScans?: number;
}

/** SARIF 导入响应 */
export interface SecurityScanImportResp {
	/** 是否至少导入并写入一次扫描 */
	ok: boolean;
	/** 入库扫描 id */
	scanId?: string;
	/** 入库发现条数 */
	findingCount?: number;
	/** 合法文档数 */
	documentCount?: number;
	/** 跳过文档数 */
	skippedDocumentCount?: number;
	/** 去重条数 */
	duplicateCount?: number;
	/** 因保留裁剪删除的扫描 id */
	removedScanIds?: string[];
	/** 降级告警（读取/解析/裁剪） */
	warnings?: string[];
	/** 文档级错误明细 */
	errors?: string[];
	/** 整体失败原因 */
	error?: string;
}

/** 跨扫比较请求 */
export interface SecurityScanCompareReq extends SecurityScanRpcScope {
	/** 前一次扫描 id（缺省取最近两次中的较早者） */
	beforeScanId?: string;
	/** 后一次扫描 id（缺省取最近两次中的较晚者） */
	afterScanId?: string;
}

/** 跨扫比较响应 */
export interface SecurityScanCompareResp {
	/** 是否成功完成比较 */
	ok: boolean;
	/** 前一次扫描元数据 */
	before?: SecurityScanMeta;
	/** 后一次扫描元数据 */
	after?: SecurityScanMeta;
	/** 新增 / 已修复 / 持续 */
	comparison?: SecurityScanComparisonResult;
	/** 失败或拒绝原因 */
	error?: string;
}

/** 保留扫描列举请求 */
export type SecurityScanListReq = SecurityScanRpcScope;

/** 保留扫描统计 */
export interface SecurityScanListStats {
	/** 保留扫描数 */
	scanCount: number;
	/** 保留扫描发现总数 */
	totalFindingCount: number;
	/** 各严重级发现数 */
	severityCounts: Record<SecurityScanLevel, number>;
	/** 产出方名称集合 */
	producers: string[];
	/** 最近一次扫描元数据 */
	latest: SecurityScanMeta | null;
}

/** 保留扫描列举响应 */
export interface SecurityScanListResp {
	/** 是否成功列举 */
	ok: boolean;
	/** 保留扫描元数据（新扫描在前） */
	scans?: SecurityScanMeta[];
	/** 汇总统计 */
	stats?: SecurityScanListStats;
	/** 失败原因 */
	error?: string;
}
