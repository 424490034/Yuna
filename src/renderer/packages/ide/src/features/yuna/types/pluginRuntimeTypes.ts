import type { AgentCommand, AgentSkill } from '../types/agentSettingsTypes';
import type { McpServerConfig } from '../types/mcpTypes';
import type { PluginInstallScope } from '../types/pluginMarketplaceTypes';

/** dsh cordis 插件贡献项（渲染层契约；与主进程 PluginDshPluginItem 形状一致） */
export type PluginRuntimeDshPlugin = {
	id: string;
	name: string;
	origin: PluginInstallScope;
	entryAbsPath: string;
	entryRelPath: string;
	pluginSourceName?: string;
	pluginRootAbs?: string;
};

export type PluginRuntimeContributionView = {
	pluginId: string;
	pluginName: string;
	installDir: string;
	scope: PluginInstallScope;
	skills: AgentSkill[];
	commands: AgentCommand[];
	mcpServers: McpServerConfig[];
	dshPlugins: PluginRuntimeDshPlugin[];
};

export type PluginRuntimeState = {
	plugins: PluginRuntimeContributionView[];
	skills: AgentSkill[];
	commands: AgentCommand[];
	mcpServers: McpServerConfig[];
	dshPlugins: PluginRuntimeDshPlugin[];
};

export const EMPTY_PLUGIN_RUNTIME_STATE: PluginRuntimeState = {
	plugins: [],
	skills: [],
	commands: [],
	mcpServers: [],
	dshPlugins: [],
};
