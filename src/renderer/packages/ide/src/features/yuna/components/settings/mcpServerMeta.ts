/**
 * mcpServerMeta — MCP server 来源/范围/同名冲突的展示口径（纯函数，无副作用）。
 *
 * 数据来源：server 配置真实字段（isBuiltin / pluginSourceName / source / id）与
 * 面板分区（IDE 专属 / 宿主继承 / 插件提供）；同名冲突由跨分区名称归一后实时聚合，
 * 不引入任何后端未下发的字段。
 *
 * 缺口登记：宿主侧 shadowed/suppressed 冲突明细当前未下发到渲染层，此处以跨分区
 * 同名聚合作为可得冲突信号；后端补字段后可在此扩展为精确冲突来源。
 */
import type { McpServerConfig, McpToolCallMetrics } from '../../types/mcpTypes';

/** 展示来源类别 */
export type McpSourceKind =
	| 'builtin'
	| 'plugin'
	| 'workspace'
	| 'market'
	| 'imported'
	| 'manual'
	| 'protocol'
	| 'unknown';

/** 展示范围类别 */
export type McpScopeKind = 'ide' | 'project' | 'user' | 'plugin';

/** 面板分区（决定范围口径与冲突参与者） */
export type McpServerSection = 'owned' | 'inherited' | 'plugin';

/** 同名冲突同伴展示数据 */
export interface McpConflictPeer {
	/** 条目定位键（section:id） */
	key: string;
	/** server 名称 */
	name: string;
	/** 来源文案 key */
	sourceKey: string;
	/** 插件来源名（存在时替代通用来源文案展示） */
	sourceName?: string;
	/** 范围文案 key */
	scopeKey: string;
	/** 所属分区 */
	section: McpServerSection;
}

/** 单个 server 的冲突结果 */
export interface McpConflictInfo {
	/** 冲突同伴（不含自身） */
	peers: McpConflictPeer[];
}

/** 冲突聚合输入 */
export interface McpConflictInput {
	/** 面板分区 */
	section: McpServerSection;
	/** 该分区 server 列表 */
	servers: readonly McpServerConfig[];
}

/** 名称归一（去空白 + 小写），用于同名判定 */
export function normalizeMcpServerName(name: string): string {
	return name.trim().toLowerCase();
}

/** 解析来源类别：内置/插件标识优先，其余读取宿主下发的 source */
export function resolveMcpSourceKind(config: McpServerConfig): McpSourceKind {
	if (config.isBuiltin) {
		return 'builtin';
	}
	if (config.pluginSourceName) {
		return 'plugin';
	}
	switch (config.source) {
		case 'builtin':
			return 'builtin';
		case 'plugin':
			return 'plugin';
		case 'workspace':
			return 'workspace';
		case 'market':
			return 'market';
		case 'imported':
			return 'imported';
		case 'protocol':
			return 'protocol';
		case 'unknown':
			return 'unknown';
		case 'manual':
			return 'manual';
		default:
			return 'manual';
	}
}

/** 来源文案 key */
export function resolveMcpSourceKey(kind: McpSourceKind): string {
	return `mcp.source.${kind}`;
}

/** 解析范围类别：插件 > 项目配置 > IDE 专属 > 用户 */
export function resolveMcpScopeKind(config: McpServerConfig, section: McpServerSection): McpScopeKind {
	if (config.pluginSourceName || section === 'plugin') {
		return 'plugin';
	}
	if (config.source === 'workspace') {
		return 'project';
	}
	if (section === 'owned' || config.id.startsWith('ide.')) {
		return 'ide';
	}
	return 'user';
}

/** 范围文案 key */
export function resolveMcpScopeKey(kind: McpScopeKind): string {
	return `mcp.scope.${kind}`;
}

/** 聚合跨分区同名冲突：返回 key=section:id 到冲突同伴的映射 */
export function collectMcpConflicts(inputs: readonly McpConflictInput[]): Map<string, McpConflictInfo> {
	// info 先把各分区条目摊平成统一展示条目
	const entries: McpConflictPeer[] = [];
	for (const input of inputs) {
		for (const config of input.servers) {
			const name = config.name.trim();
			if (!name) {
				continue;
			}
			const sourceKind = resolveMcpSourceKind(config);
			const scopeKind = resolveMcpScopeKind(config, input.section);
			entries.push({
				key: `${input.section}:${config.id}`,
				name,
				sourceKey: resolveMcpSourceKey(sourceKind),
				...(config.pluginSourceName ? { sourceName: config.pluginSourceName } : {}),
				scopeKey: resolveMcpScopeKey(scopeKind),
				section: input.section,
			});
		}
	}
	// info 按归一名称分组，仅组内条目数大于 1 视为同名冲突
	const byName = new Map<string, McpConflictPeer[]>();
	for (const entry of entries) {
		// info 当前条目的归一名称
		const nameKey = normalizeMcpServerName(entry.name);
		// info 同名称分组列表
		const list = byName.get(nameKey) ?? [];
		list.push(entry);
		byName.set(nameKey, list);
	}
	// info 冲突结果映射（key=section:id）
	const result = new Map<string, McpConflictInfo>();
	for (const list of byName.values()) {
		if (list.length < 2) {
			continue;
		}
		for (const entry of list) {
			result.set(entry.key, {
				peers: list.filter((peer) => peer.key !== entry.key),
			});
		}
	}
	return result;
}

/** 是否具备真实调用指标（无调用数据时渲染占位，不伪造 0） */
export function hasMcpToolCalls(
	metrics: McpToolCallMetrics | undefined,
): metrics is McpToolCallMetrics {
	return !!metrics && metrics.totalCount > 0;
}

/** 延迟格式化：不足 1 秒展示整数毫秒，否则展示一位小数秒 */
export function formatMcpLatencyMs(durationMs: number | undefined): string | null {
	if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) {
		return null;
	}
	if (durationMs >= 1000) {
		return `${(durationMs / 1000).toFixed(1)}s`;
	}
	return `${Math.round(durationMs)}ms`;
}
