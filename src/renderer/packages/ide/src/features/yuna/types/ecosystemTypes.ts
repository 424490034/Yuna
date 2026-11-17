/**
 * 生态能力契约（与主进程 `/ide/ecosystem/rpc` 响应一致）。
 */
import type {
	CapabilityAvailabilityState,
	CapabilitySourceGroup,
	CapabilitySourceId,
} from '../../../../../../../shared/ide/capabilitySources';

/** 条目类型 */
export type EcosystemItemKind = 'skill' | 'command' | 'agent' | 'plugin';

/** 来源层级 */
export type EcosystemSource = 'builtin' | 'plugin' | 'user' | 'project';

/** 发现条目 */
export interface EcosystemItem {
	/** 类型 */
	kind: EcosystemItemKind;
	/** 名称 */
	name: string;
	/** 来源 */
	source: EcosystemSource;
	/** 路径或命令标识 */
	path: string;
	/** 版本（可选） */
	version?: string;
	/** 描述（可选） */
	description?: string;
	/** 细粒度来源 provider（技能条目） */
	provider?: string;
}

/** 覆盖记录 */
export interface EcosystemDuplicate {
	/** 类型 */
	kind: EcosystemItemKind;
	/** 名称 */
	name: string;
	/** 保留项 */
	kept: EcosystemItem;
	/** 被覆盖项 */
	dropped: EcosystemItem[];
}

/** 发现快照 */
export interface EcosystemDiscoverySnapshot {
	/** 工作区根 */
	workspaceRoot: string | null;
	/** 扫描时间戳 */
	scannedAt: number;
	/** 条目 */
	items: EcosystemItem[];
	/** 停用来源条目（不占同名键） */
	disabled: EcosystemItem[];
	/** 预过滤条目（能力源整体关闭，不占同名键） */
	filtered?: EcosystemItem[];
	/** 被抑制条目（隐藏技能，占同名键但不注入） */
	suppressed?: EcosystemItem[];
	/** 等效遮挡条目（同一文件跨来源别名） */
	equivalentShadowed?: EcosystemItem[];
	/** 覆盖记录 */
	duplicates: EcosystemDuplicate[];
	/** 统计 */
	summary: {
		/** 总数 */
		total: number;
		/** 按类型 */
		byKind: Record<string, number>;
		/** 按来源 */
		bySource: Record<string, number>;
		/** 按 provider（技能条目） */
		byProvider: Record<string, number>;
	};
	/** 扫描错误 */
	errors: string[];
}

/** 钩子类型 */
export type EcosystemHookKind = 'pre-tool' | 'post-tool' | 'session-end' | 'pre-shutdown';

/** 钩子配置条目 */
export interface EcosystemHookEntry {
	/** 名称 */
	name: string;
	/** 类型 */
	kind: EcosystemHookKind;
	/** 工具匹配器 */
	matcher: string;
	/** 子进程命令 */
	command: string;
	/** 超时（毫秒） */
	timeoutMs: number;
	/** 是否启用 */
	enabled: boolean;
}

/** 工作区钩子状态 */
export interface EcosystemHooksStatus {
	/** 工作区根 */
	workspaceRoot: string | null;
	/** 配置文件路径 */
	configPath: string | null;
	/** 文件是否存在 */
	exists: boolean;
	/** 设置开关 */
	enabled: boolean;
	/** 当前配置是否已审批 */
	approved: boolean;
	/** 配置指纹 */
	configHash: string;
	/** 钩子条目 */
	hooks: EcosystemHookEntry[];
	/** 解析错误 */
	errors: string[];
}

/** 能力源快照 */
export interface EcosystemCapabilitySourcesSnapshot {
	/** 生成时间 */
	generatedAt: number;
	/** 按来源分组 */
	groups: CapabilitySourceGroup[];
	/** 扫描错误 */
	errors: string[];
	/** 各来源可用性四态 */
	availability: Record<CapabilitySourceId, CapabilityAvailabilityState>;
}

/** RPC 响应 */
export interface EcosystemRpcResponse {
	/** 是否成功 */
	ok: boolean;
	/** 错误说明 */
	error?: string;
	/** 发现快照 */
	discovery?: EcosystemDiscoverySnapshot;
	/** 钩子状态 */
	hooks?: EcosystemHooksStatus;
	/** 能力源快照 */
	capabilitySources?: EcosystemCapabilitySourcesSnapshot;
}

/** RPC 动作 */
export type EcosystemRpcAction = 'getState' | 'refresh' | 'clearHooksApproval';
