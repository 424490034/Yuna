/**
 * pluginFeatureSummary — 已装插件能力计数与遮蔽汇总（纯函数）
 *
 * 数据来自插件运行态贡献与冲突裁决记录：
 *   total     = 插件全部贡献条数（技能/命令/MCP/LSP/工具/钩子/设置）
 *   available = 未被其他插件遮蔽的贡献条数
 */
import type { PluginContributionConflict } from '../../../types/pluginRuntimeTypes';

/** 能力计数所需的最小贡献结构（运行态视图可直接赋值） */
export interface PluginFeatureContributionInput {
	/** 贡献键（scope:installDir） */
	pluginId: string;
	/** 技能贡献 */
	skills: ReadonlyArray<unknown>;
	/** 命令贡献 */
	commands: ReadonlyArray<unknown>;
	/** MCP server 贡献 */
	mcpServers: ReadonlyArray<unknown>;
	/** LSP server 贡献 */
	lspServers?: ReadonlyArray<unknown>;
	/** 工具贡献 */
	tools?: ReadonlyArray<unknown>;
	/** 钩子贡献 */
	hooks?: ReadonlyArray<unknown>;
	/** 设置贡献 */
	settings?: ReadonlyArray<unknown>;
}

/** 已装插件能力汇总 */
export interface PluginFeatureSummary {
	/** 能力总数（可用 + 被遮蔽） */
	total: number;
	/** 可用能力数（未被遮蔽） */
	available: number;
	/** 遮蔽来源插件展示名（去重） */
	shadowedBy: string[];
}

/**
 * 汇总单个插件全部贡献类型条数。
 * @param plugin 插件贡献视图
 * @returns 贡献总条数
 */
export function countPluginContributions(plugin: PluginFeatureContributionInput): number {
	return (
		plugin.skills.length +
		plugin.commands.length +
		plugin.mcpServers.length +
		(plugin.lspServers?.length ?? 0) +
		(plugin.tools?.length ?? 0) +
		(plugin.hooks?.length ?? 0) +
		(plugin.settings?.length ?? 0)
	);
}

/** 能力汇总入参 */
export interface SummarizePluginFeaturesParams {
	/** 插件贡献视图 */
	plugin: PluginFeatureContributionInput | undefined;
	/** 贡献冲突记录 */
	conflicts: ReadonlyArray<PluginContributionConflict> | undefined;
}

/**
 * 汇总插件能力可用/总数与遮蔽来源。
 * @param params 插件贡献视图与冲突记录
 * @returns 汇总结果；插件不存在或无任何贡献时返回 null（面板隐藏徽标，不显示假 0）
 */
export function summarizePluginFeatures(params: SummarizePluginFeaturesParams): PluginFeatureSummary | null {
	const { plugin, conflicts } = params;
	if (!plugin) {
		return null;
	}
	const total = countPluginContributions(plugin);
	if (total <= 0) {
		return null;
	}
	let shadowed = 0;
	const shadowedBy: string[] = [];
	for (const conflict of conflicts ?? []) {
		// info 仅统计被本插件贡献命中的遮蔽记录
		const dropped = conflict.dropped.filter((origin) => origin.pluginId === plugin.pluginId);
		if (dropped.length === 0) {
			continue;
		}
		shadowed += dropped.length;
		const keeperName = conflict.kept.pluginName.trim();
		if (keeperName && !shadowedBy.includes(keeperName)) {
			shadowedBy.push(keeperName);
		}
	}
	return {
		total,
		available: Math.max(0, total - shadowed),
		shadowedBy,
	};
}
