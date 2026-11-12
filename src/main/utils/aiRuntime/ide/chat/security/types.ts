/**
 * 本地安全扫描工具的类型与注入契约。
 *
 * 只覆盖本地扫描闭环：preflight / start / status / cancel / validate。
 * 子代理派发、子代理等待、子代理停止与扫描存储均以依赖注入提供，便于单测替换。
 */
import type {
	SecurityScanBundle,
	SecurityScanFinding,
	SecurityScanLevel,
	SecurityScanMeta,
	SecurityScanRegistration,
	SecurityScanStatus,
} from '../ideSecurityScanStoreCore';
import type {
	SecurityScanProgress,
	SecurityScanSubagentProgress,
} from './progressTypes';

export type { SecurityScanProgress, SecurityScanSubagentProgress } from './progressTypes';

/** 本地安全扫描动作白名单 */
export type SecurityScanAction = 'preflight' | 'start' | 'status' | 'cancel' | 'validate';

/** 发现处置结论：真实问题 / 误报 / 待定 */
export type SecurityScanDisposition = 'validated' | 'rejected' | 'pending';

/** 扫描目标类型 */
export type SecurityScanTargetKind = 'repository' | 'scoped_path' | 'ref_diff' | 'working_tree';

/** 运行阶段（工具侧状态机） */
export type SecurityScanOperationPhase =
	| 'queued'
	| 'running'
	| 'completed'
	| 'partial'
	| 'cancelled'
	| 'failed';

/** 扫描目标 */
export interface SecurityScanTarget {
	/** 目标类型 */
	kind: SecurityScanTargetKind;
	/** 包含路径（仓库相对） */
	includePaths: string[];
	/** 排除路径（仓库相对） */
	excludePaths: string[];
	/** 基准修订（ref_diff） */
	baseRevision?: string;
	/** 目标修订（ref_diff） */
	headRevision?: string;
}

/** 可用规则条目 */
export interface SecurityScanRule {
	/** 规则 id */
	id: string;
	/** 规则标题 */
	title: string;
	/** 对应严重级 */
	severity: SecurityScanLevel;
	/** 风险分类 */
	category: string;
}

/** preflight 结果（前置条件快照） */
export interface SecurityScanPreflight {
	/** 工作区根 */
	workspaceRoot: string;
	/** 是否满足启动条件 */
	ready: boolean;
	/** 阻断原因（ready=false 时非空） */
	blockers: string[];
	/** 目标范围 */
	target: SecurityScanTarget;
	/** 已有扫描记录（新在前） */
	existingScans: Array<{
		id: string;
		status: SecurityScanStatus;
		findingCount: number;
		createdAt: string;
	}>;
	/** 可用规则 */
	rules: SecurityScanRule[];
	/** 扫描代理可用性 */
	agent: { name: string; available: boolean };
}

/** 运行快照 */
export interface SecurityScanOperationSnapshot {
	/** 运行 id */
	operationId: string;
	/** 扫描 id */
	scanId: string;
	/** 运行阶段 */
	phase: SecurityScanOperationPhase;
	/** 创建时间 */
	createdAt: string;
	/** 更新时间 */
	updatedAt: string;
	/** 子代理任务 id */
	taskId?: string;
	/** 发现条数 */
	findingCount: number;
	/** 失败原因 */
	error?: string;
	/** 运行进度（运行中周期写入） */
	progress?: SecurityScanProgress;
}

/** 发现摘要条目 */
export interface SecurityScanFindingSummary {
	/** 发现 id */
	id: string;
	/** 严重级 */
	severity: SecurityScanLevel;
	/** 标题 */
	title: string;
	/** 处置状态 */
	disposition?: string;
}

/** status 结果 */
export interface SecurityScanStatusSnapshot {
	/** 运行快照（存在进程内记录时） */
	operation?: SecurityScanOperationSnapshot;
	/** 运行进度（存在运行记录时） */
	progress?: SecurityScanProgress;
	/** 扫描元数据 */
	scan: {
		id: string;
		status: SecurityScanStatus;
		findingCount: number;
		createdAt: string;
		producer: string;
	};
	/** 发现摘要 */
	findings: {
		total: number;
		bySeverity: Record<SecurityScanLevel, number>;
		top: SecurityScanFindingSummary[];
	};
}

/** start 结果 */
export interface SecurityScanStartResult {
	/** 是否成功派出 */
	ok: boolean;
	/** 扫描 id */
	scanId?: string;
	/** 运行 id */
	operationId?: string;
	/** 失败原因 */
	error?: string;
}

/** cancel 结果 */
export interface SecurityScanCancelResult {
	/** 是否受理取消 */
	cancelled: boolean;
	/** 取消后的运行快照 */
	operation?: SecurityScanOperationSnapshot;
	/** 失败原因 */
	error?: string;
}

/** validate 结果 */
export interface SecurityScanValidateResult {
	/** 是否写回成功 */
	ok: boolean;
	/** 更新后的发现 */
	finding?: SecurityScanFinding;
	/** 失败原因 */
	error?: string;
}

/** 子代理派发请求 */
export interface SecurityScanSubagentRequest {
	/** 扫描任务书 */
	prompt: string;
	/** 工作区根 */
	workspaceRoot: string;
	/** 目标子代理名 */
	subagentType: string;
}

/** 子代理派发结论 */
export interface SecurityScanSubagentDispatchResult {
	/** 是否派出 */
	ok: boolean;
	/** 子代理任务 id */
	taskId?: string;
	/** 失败原因 */
	error?: string;
}

/** 子代理等待结论 */
export interface SecurityScanSubagentWaitResult {
	/** 终态类型 */
	status: 'completed' | 'failed' | 'stopped' | 'timeout' | 'missing';
	/** 子代理产出文本 */
	output?: string;
	/** 失败原因 */
	error?: string;
}

/** 子代理派发函数 */
export type SecurityScanSubagentDispatcher = (
	request: SecurityScanSubagentRequest,
) => Promise<SecurityScanSubagentDispatchResult>;

/** 子代理等待函数（可选择上报运行中进度） */
export type SecurityScanSubagentWaiter = (
	taskId: string,
	onProgress?: (progress: SecurityScanSubagentProgress) => void,
) => Promise<SecurityScanSubagentWaitResult>;

/** 子代理停止函数 */
export type SecurityScanSubagentStopper = (taskId: string) => Promise<boolean>;

/** 扫描存储适配器（单测注入内存替身） */
export interface SecurityScanStoreAdapter {
	/** 登记或覆盖一次扫描 */
	register: (input: SecurityScanRegistration) => Promise<SecurityScanMeta>;
	/** 列出已登记扫描 */
	list: () => Promise<SecurityScanMeta[]>;
	/** 读取扫描包 */
	get: (id: string) => Promise<SecurityScanBundle | null>;
}

/** 工具依赖 */
export interface SecurityScanToolDeps {
	/** 工作区根 */
	workspaceRoot: string;
	/** 承载线程 id */
	threadId?: string;
	/** 扫描存储 */
	store: SecurityScanStoreAdapter;
	/** 子代理派发 */
	dispatchSubagent: SecurityScanSubagentDispatcher;
	/** 子代理等待 */
	waitSubagent: SecurityScanSubagentWaiter;
	/** 子代理停止 */
	stopSubagent?: SecurityScanSubagentStopper;
	/** 扫描总超时（毫秒；缺省 10 分钟） */
	timeoutMs?: number;
	/** 当前时间（测试注入） */
	now?: () => Date;
}
