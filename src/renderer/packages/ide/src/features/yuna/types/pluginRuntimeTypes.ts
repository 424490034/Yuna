import type { AgentCommand, AgentSkill } from '../types/agentSettingsTypes';
import type { McpServerConfig } from '../types/mcpTypes';
import type { PluginInstallScope } from '../types/pluginMarketplaceTypes';

/** 插件贡献类型（与运行态裁决类型同形） */
export type PluginContributionType = 'skill' | 'agent' | 'command' | 'mcp' | 'lsp' | 'hook' | 'tool' | 'setting';

/** 贡献来源描述 */
export interface PluginContributionOrigin {
	/** 插件展示名 */
	pluginName: string;
	/** 贡献键（scope:installDir） */
	pluginId: string;
	/** 来源域 */
	scope: PluginInstallScope;
}

/** 单条贡献冲突记录 */
export interface PluginContributionConflict {
	/** 贡献类型 */
	type: PluginContributionType;
	/** 冲突键 */
	key: string;
	/** 存活来源 */
	kept: PluginContributionOrigin;
	/** 被遮蔽来源 */
	dropped: PluginContributionOrigin[];
}

/** 通用贡献引用（仅用于计数，不渲染明细） */
export interface PluginContributionRef {
	/** 贡献唯一标识 */
	id: string;
}

export type PluginRuntimeContributionView = {
	pluginId: string;
	pluginName: string;
	installDir: string;
	scope: PluginInstallScope;
	skills: AgentSkill[];
	commands: AgentCommand[];
	mcpServers: McpServerConfig[];
	/** LSP server 贡献 */
	lspServers?: PluginContributionRef[];
	/** 工具贡献 */
	tools?: PluginContributionRef[];
	/** 钩子贡献 */
	hooks?: PluginContributionRef[];
	/** 设置贡献 */
	settings?: PluginContributionRef[];
};

export type PluginRuntimeState = {
	plugins: PluginRuntimeContributionView[];
	skills: AgentSkill[];
	commands: AgentCommand[];
	mcpServers: McpServerConfig[];
	/** 贡献冲突记录（项目域优先，同域先到先得） */
	contributionConflicts?: PluginContributionConflict[];
};

export const EMPTY_PLUGIN_RUNTIME_STATE: PluginRuntimeState = {
	plugins: [],
	skills: [],
	commands: [],
	mcpServers: [],
	contributionConflicts: [],
};
