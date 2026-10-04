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

export type PluginRuntimeState = {
	plugins: PluginRuntimeContributionView[];
	skills: AgentSkill[];
	commands: AgentCommand[];
	mcpServers: McpServerConfig[];
};

export const EMPTY_PLUGIN_RUNTIME_STATE: PluginRuntimeState = {
	plugins: [],
	skills: [],
	commands: [],
	mcpServers: [],
};
