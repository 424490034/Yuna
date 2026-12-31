/**
 * 设置域切片类型：各域 Provider 只暴露所属域字段，隔离无关域重渲染。
 */

import type { AppLocale } from '../../i18n';
import type { SettingsPageProps } from '../../types/settingsNav';

// 设置页完整属性（作为各域切片数据源）
type P = SettingsPageProps;

/** 通用域（偏好/外观/编辑器/代理/身份等） */
export interface GeneralSettingsDomain {
	shell: P['shell'];
	startupWindowPreference: P['startupWindowPreference'];
	onChangeStartupWindowPreference: P['onChangeStartupWindowPreference'];
	chatAutoScrollEnabled: P['chatAutoScrollEnabled'];
	onChangeChatAutoScrollEnabled: P['onChangeChatAutoScrollEnabled'];
	providerIdentity: P['providerIdentity'];
	onChangeProviderIdentity: P['onChangeProviderIdentity'];
	globalProxy: P['globalProxy'];
	onChangeGlobalProxy: P['onChangeGlobalProxy'];
	downloadProxy: P['downloadProxy'];
	onChangeDownloadProxy: P['onChangeDownloadProxy'];
	roleModelSettings: P['roleModelSettings'];
	onChangeRoleModelSettings: P['onChangeRoleModelSettings'];
	modelEntries: P['modelEntries'];
	modelProviders: P['modelProviders'];
	providerPolicies: P['providerPolicies'];
	colorMode: P['colorMode'];
	onChangeColorMode: P['onChangeColorMode'];
	effectiveColorScheme: P['effectiveColorScheme'];
	appearanceSettings: P['appearanceSettings'];
	onChangeAppearanceSettings: P['onChangeAppearanceSettings'];
	editorSettings: P['editorSettings'];
	onChangeEditorSettings: P['onChangeEditorSettings'];
	onPersistLanguage: (locale: AppLocale) => void;
}

/** 模型域（提供商/条目/默认模型/平台覆盖） */
export interface ModelsSettingsDomain {
	shell: P['shell'];
	defaultModel: P['defaultModel'];
	modelProviders: P['modelProviders'];
	modelEntries: P['modelEntries'];
	providerIdentity: P['providerIdentity'];
	providerIdentityOverrides: P['providerIdentityOverrides'];
	providerProxyOverrides: P['providerProxyOverrides'];
	providerPolicies: P['providerPolicies'];
	onChangeProviderPolicies: P['onChangeProviderPolicies'];
	onChangeModelProviders: P['onChangeModelProviders'];
	onChangeModelEntries: P['onChangeModelEntries'];
	onPickDefaultModel: P['onPickDefaultModel'];
	onChangeProviderIdentityOverride: P['onChangeProviderIdentityOverride'];
	onChangeProviderProxyOverride: P['onChangeProviderProxyOverride'];
	showTransientToast: P['showTransientToast'];
}

/** 智能体域（规则/技能/子代理/团队/机器人） */
export interface AgentsSettingsDomain {
	shell: P['shell'];
	workspaceOpen: P['workspaceOpen'];
	agentCustomization: P['agentCustomization'];
	onChangeAgentCustomization: P['onChangeAgentCustomization'];
	teamSettings: P['teamSettings'];
	onChangeTeamSettings: P['onChangeTeamSettings'];
	botIntegrations: P['botIntegrations'];
	onChangeBotIntegrations: P['onChangeBotIntegrations'];
	modelEntries: P['modelEntries'];
	modelProviders: P['modelProviders'];
	onOpenSkillCreator: P['onOpenSkillCreator'];
	onOpenWorkspaceSkillFile: P['onOpenWorkspaceSkillFile'];
	onDeleteWorkspaceSkillDisk: P['onDeleteWorkspaceSkillDisk'];
	onRefreshDiskSkills: P['onRefreshDiskSkills'];
	onRefreshGlobalSkills: P['onRefreshGlobalSkills'];
}

/** 搜索域（搜索/浏览器/索引共享智能体配置） */
export interface SearchSettingsDomain {
	shell: P['shell'];
	workspaceOpen: P['workspaceOpen'];
	agentCustomization: P['agentCustomization'];
	onChangeAgentCustomization: P['onChangeAgentCustomization'];
}

/** 外部调用域（浏览器引擎/语音） */
export interface CapabilitySettingsDomain {
	shell: P['shell'];
	capabilitySettings: P['capabilitySettings'];
	onChangeCapabilitySettings: P['onChangeCapabilitySettings'];
}

/** MCP 域（IDE 专属与宿主继承 server） */
export interface McpSettingsDomain {
	shell: P['shell'];
	mcpServers: P['mcpServers'];
	mcpStatuses: P['mcpStatuses'];
	onChangeMcpServers: P['onChangeMcpServers'];
	onRefreshMcpStatuses: P['onRefreshMcpStatuses'];
	onStartMcpServer: P['onStartMcpServer'];
	onStopMcpServer: P['onStopMcpServer'];
	onRestartMcpServer: P['onRestartMcpServer'];
	inheritedMcpServers: P['inheritedMcpServers'];
	inheritedMcpStatuses: P['inheritedMcpStatuses'];
	inheritedMcpOverrides: P['inheritedMcpOverrides'];
	onToggleInheritedMcpServer: P['onToggleInheritedMcpServer'];
	onRefreshInheritedMcpStatuses: P['onRefreshInheritedMcpStatuses'];
	onRefreshInheritedMcpServers: P['onRefreshInheritedMcpServers'];
	/** MCP 启动窗口毫秒数（undefined = 未配置走后端默认） */
	mcpStartupTimeoutMs: P['mcpStartupTimeoutMs'];
	/** MCP 启动窗口变更 */
	onChangeMcpStartupTimeoutMs: P['onChangeMcpStartupTimeoutMs'];
}

/** 工具域（编码 CLI/语言服务器/调试适配器） */
export interface ToolsSettingsDomain {
	shell: P['shell'];
}
