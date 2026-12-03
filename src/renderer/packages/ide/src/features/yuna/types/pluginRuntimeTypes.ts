import type { AgentCommand, AgentSkill } from '../types/agentSettingsTypes';
import type { McpServerConfig } from '../types/mcpTypes';
import type { PluginInstallScope } from '../types/pluginMarketplaceTypes';

export type PluginRuntimeContributionView = {
	pluginId: string;
	pluginName: string;
	installDir: string;
	scope: PluginInstallScope;
	skills: AgentSkill[];
	commands: AgentCommand[];
	mcpServers: McpServerConfig[];
};

/** 插件模型条目视图（插件注册的 LLM 模型在选择器中的投影，本阶段仅展示不可选） */
export interface PluginModelEntryView {
	/** 条目 id（plm-<provider>:<modelId>，跨域去重键） */
	id: string;
	/** provider 路由标识 */
	provider: string;
	/** provider 展示名 */
	providerName: string;
	/** 模型展示名 */
	modelName: string;
	/** 模型描述（可选） */
	description?: string;
}

export type PluginRuntimeState = {
	plugins: PluginRuntimeContributionView[];
	skills: AgentSkill[];
	commands: AgentCommand[];
	mcpServers: McpServerConfig[];
	/** 插件注册的 LLM 模型（cordis 注册表快照投影） */
	models: PluginModelEntryView[];
};

export const EMPTY_PLUGIN_RUNTIME_STATE: PluginRuntimeState = {
	plugins: [],
	skills: [],
	commands: [],
	mcpServers: [],
	models: [],
};
