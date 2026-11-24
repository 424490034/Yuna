/**
 * 设置页按域拆片：每个设置域独立 context，域内值/回调引用稳定。
 * 单一域变化只通知该域消费者，避免整页与全部面板重渲染。
 */

import { createContext, useCallback, useContext, useMemo, useRef, type ReactNode } from 'react';
import type { AppLocale } from '../../i18n';
import type { SettingsPageProps } from '../../types/settingsNav';

type P = SettingsPageProps;

/** 通用域（偏好/外观/编辑器/代理/身份等） */
export interface GeneralSettingsDomain {
	shell: P['shell'];
	startupWindowPreference: P['startupWindowPreference'];
	onChangeStartupWindowPreference: P['onChangeStartupWindowPreference'];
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

/** 外部调用域（浏览器引擎/电脑操作/语音） */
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
}

/** 工具域（编码 CLI/语言服务器/调试适配器） */
export interface ToolsSettingsDomain {
	shell: P['shell'];
}

const GeneralDomainContext = createContext<GeneralSettingsDomain | null>(null);
const ModelsDomainContext = createContext<ModelsSettingsDomain | null>(null);
const AgentsDomainContext = createContext<AgentsSettingsDomain | null>(null);
const SearchDomainContext = createContext<SearchSettingsDomain | null>(null);
const CapabilityDomainContext = createContext<CapabilitySettingsDomain | null>(null);
const McpDomainContext = createContext<McpSettingsDomain | null>(null);
const ToolsDomainContext = createContext<ToolsSettingsDomain | null>(null);

/** 稳定回调：包装函数引用恒定，内部始终调用最新传入实现 */
function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
	const fnRef = useRef(fn);
	fnRef.current = fn;
	return useCallback((...args: A) => fnRef.current(...args), []);
}

/** 可选稳定回调：引用恒定，未传入实现时安全空转 */
function useOptionalStableCallback<A extends unknown[], R>(
	fn: ((...args: A) => R) | undefined,
): (...args: A) => R {
	const fnRef = useRef(fn);
	fnRef.current = fn;
	return useCallback(
		(...args: A): R => (fnRef.current ? fnRef.current(...args) : (undefined as R)),
		[],
	);
}

interface SettingsDomainsProviderProps {
	/** 设置页完整属性（作为各域切片数据源） */
	value: P;
	children: ReactNode;
}

/** 设置域 Provider：按域缓存切片值，仅变化域更新引用 */
export function SettingsDomainsProvider(props: SettingsDomainsProviderProps) {
	const { value: p, children } = props;

	// 上游内联回调统一转稳定引用，避免无关域变化带动域值换引用
	const onPersistLanguage = useStableCallback((locale: AppLocale) => p.onPersistLanguage?.(locale));
	const onPickDefaultModel = useStableCallback((id: string) => p.onPickDefaultModel(id));
	const onChangeColorMode = useStableCallback((mode: P['colorMode'], origin?: Parameters<P['onChangeColorMode']>[1]) =>
		p.onChangeColorMode(mode, origin),
	);
	const showTransientToast = useOptionalStableCallback(p.showTransientToast);
	const onChangeProviderPolicies = useOptionalStableCallback(p.onChangeProviderPolicies);
	const onChangeProviderIdentityOverride = useOptionalStableCallback(p.onChangeProviderIdentityOverride);
	const onChangeProviderProxyOverride = useOptionalStableCallback(p.onChangeProviderProxyOverride);
	const onRefreshInheritedMcpServers = useOptionalStableCallback(p.onRefreshInheritedMcpServers);

	// 通用域：外观/编辑器/代理/身份等偏好
	const general = useMemo<GeneralSettingsDomain>(
		() => ({
			shell: p.shell,
			startupWindowPreference: p.startupWindowPreference,
			onChangeStartupWindowPreference: p.onChangeStartupWindowPreference,
			providerIdentity: p.providerIdentity,
			onChangeProviderIdentity: p.onChangeProviderIdentity,
			globalProxy: p.globalProxy,
			onChangeGlobalProxy: p.onChangeGlobalProxy,
			downloadProxy: p.downloadProxy,
			onChangeDownloadProxy: p.onChangeDownloadProxy,
			roleModelSettings: p.roleModelSettings,
			onChangeRoleModelSettings: p.onChangeRoleModelSettings,
			modelEntries: p.modelEntries,
			modelProviders: p.modelProviders,
			colorMode: p.colorMode,
			onChangeColorMode,
			effectiveColorScheme: p.effectiveColorScheme,
			appearanceSettings: p.appearanceSettings,
			onChangeAppearanceSettings: p.onChangeAppearanceSettings,
			editorSettings: p.editorSettings,
			onChangeEditorSettings: p.onChangeEditorSettings,
			onPersistLanguage,
		}),
		[
			p.shell,
			p.startupWindowPreference,
			p.onChangeStartupWindowPreference,
			p.providerIdentity,
			p.onChangeProviderIdentity,
			p.globalProxy,
			p.onChangeGlobalProxy,
			p.downloadProxy,
			p.onChangeDownloadProxy,
			p.roleModelSettings,
			p.onChangeRoleModelSettings,
			p.modelEntries,
			p.modelProviders,
			p.colorMode,
			onChangeColorMode,
			p.effectiveColorScheme,
			p.appearanceSettings,
			p.onChangeAppearanceSettings,
			p.editorSettings,
			p.onChangeEditorSettings,
			onPersistLanguage,
		],
	);

	// 模型域：本地提供商、条目、默认模型与平台覆盖
	const models = useMemo<ModelsSettingsDomain>(
		() => ({
			shell: p.shell,
			defaultModel: p.defaultModel,
			modelProviders: p.modelProviders,
			modelEntries: p.modelEntries,
			providerIdentity: p.providerIdentity,
			providerIdentityOverrides: p.providerIdentityOverrides,
			providerProxyOverrides: p.providerProxyOverrides,
			providerPolicies: p.providerPolicies,
			onChangeProviderPolicies,
			onChangeModelProviders: p.onChangeModelProviders,
			onChangeModelEntries: p.onChangeModelEntries,
			onPickDefaultModel,
			onChangeProviderIdentityOverride,
			onChangeProviderProxyOverride,
			showTransientToast,
		}),
		[
			p.shell,
			p.defaultModel,
			p.modelProviders,
			p.modelEntries,
			p.providerIdentity,
			p.providerIdentityOverrides,
			p.providerProxyOverrides,
			p.providerPolicies,
			onChangeProviderPolicies,
			p.onChangeModelProviders,
			p.onChangeModelEntries,
			onPickDefaultModel,
			onChangeProviderIdentityOverride,
			onChangeProviderProxyOverride,
			showTransientToast,
		],
	);

	// 智能体域：规则/技能/子代理/团队/机器人
	const agents = useMemo<AgentsSettingsDomain>(
		() => ({
			shell: p.shell,
			workspaceOpen: p.workspaceOpen,
			agentCustomization: p.agentCustomization,
			onChangeAgentCustomization: p.onChangeAgentCustomization,
			teamSettings: p.teamSettings,
			onChangeTeamSettings: p.onChangeTeamSettings,
			botIntegrations: p.botIntegrations,
			onChangeBotIntegrations: p.onChangeBotIntegrations,
			modelEntries: p.modelEntries,
			modelProviders: p.modelProviders,
			onOpenSkillCreator: p.onOpenSkillCreator,
			onOpenWorkspaceSkillFile: p.onOpenWorkspaceSkillFile,
			onDeleteWorkspaceSkillDisk: p.onDeleteWorkspaceSkillDisk,
			onRefreshDiskSkills: p.onRefreshDiskSkills,
			onRefreshGlobalSkills: p.onRefreshGlobalSkills,
		}),
		[
			p.shell,
			p.workspaceOpen,
			p.agentCustomization,
			p.onChangeAgentCustomization,
			p.teamSettings,
			p.onChangeTeamSettings,
			p.botIntegrations,
			p.onChangeBotIntegrations,
			p.modelEntries,
			p.modelProviders,
			p.onOpenSkillCreator,
			p.onOpenWorkspaceSkillFile,
			p.onDeleteWorkspaceSkillDisk,
			p.onRefreshDiskSkills,
			p.onRefreshGlobalSkills,
		],
	);

	// 搜索域：与智能体配置共享项目记忆索引开关
	const search = useMemo<SearchSettingsDomain>(
		() => ({
			shell: p.shell,
			workspaceOpen: p.workspaceOpen,
			agentCustomization: p.agentCustomization,
			onChangeAgentCustomization: p.onChangeAgentCustomization,
		}),
		[p.shell, p.workspaceOpen, p.agentCustomization, p.onChangeAgentCustomization],
	);

	// 能力域：外部调用（浏览器/电脑/语音）
	const capability = useMemo<CapabilitySettingsDomain>(
		() => ({
			shell: p.shell,
			capabilitySettings: p.capabilitySettings,
			onChangeCapabilitySettings: p.onChangeCapabilitySettings,
		}),
		[p.shell, p.capabilitySettings, p.onChangeCapabilitySettings],
	);

	// MCP 域：IDE 专属与宿主继承 server 列表/状态/动作
	const mcp = useMemo<McpSettingsDomain>(
		() => ({
			shell: p.shell,
			mcpServers: p.mcpServers,
			mcpStatuses: p.mcpStatuses,
			onChangeMcpServers: p.onChangeMcpServers,
			onRefreshMcpStatuses: p.onRefreshMcpStatuses,
			onStartMcpServer: p.onStartMcpServer,
			onStopMcpServer: p.onStopMcpServer,
			onRestartMcpServer: p.onRestartMcpServer,
			inheritedMcpServers: p.inheritedMcpServers,
			inheritedMcpStatuses: p.inheritedMcpStatuses,
			inheritedMcpOverrides: p.inheritedMcpOverrides,
			onToggleInheritedMcpServer: p.onToggleInheritedMcpServer,
			onRefreshInheritedMcpStatuses: p.onRefreshInheritedMcpStatuses,
			onRefreshInheritedMcpServers,
		}),
		[
			p.shell,
			p.mcpServers,
			p.mcpStatuses,
			p.onChangeMcpServers,
			p.onRefreshMcpStatuses,
			p.onStartMcpServer,
			p.onStopMcpServer,
			p.onRestartMcpServer,
			p.inheritedMcpServers,
			p.inheritedMcpStatuses,
			p.inheritedMcpOverrides,
			p.onToggleInheritedMcpServer,
			p.onRefreshInheritedMcpStatuses,
			onRefreshInheritedMcpServers,
		],
	);

	// 工具域：编码 CLI / 语言服务器 / 调试适配器
	const tools = useMemo<ToolsSettingsDomain>(() => ({ shell: p.shell }), [p.shell]);

	return (
		<GeneralDomainContext.Provider value={general}>
			<ModelsDomainContext.Provider value={models}>
				<AgentsDomainContext.Provider value={agents}>
					<SearchDomainContext.Provider value={search}>
						<CapabilityDomainContext.Provider value={capability}>
							<McpDomainContext.Provider value={mcp}>
								<ToolsDomainContext.Provider value={tools}>{children}</ToolsDomainContext.Provider>
							</McpDomainContext.Provider>
						</CapabilityDomainContext.Provider>
					</SearchDomainContext.Provider>
				</AgentsDomainContext.Provider>
			</ModelsDomainContext.Provider>
		</GeneralDomainContext.Provider>
	);
}

/** 读取通用设置域 */
export function useGeneralSettingsDomain(): GeneralSettingsDomain {
	const value = useContext(GeneralDomainContext);
	if (!value) {
		throw new Error('useGeneralSettingsDomain: missing provider');
	}
	return value;
}

/** 读取模型设置域 */
export function useModelsSettingsDomain(): ModelsSettingsDomain {
	const value = useContext(ModelsDomainContext);
	if (!value) {
		throw new Error('useModelsSettingsDomain: missing provider');
	}
	return value;
}

/** 读取智能体设置域 */
export function useAgentsSettingsDomain(): AgentsSettingsDomain {
	const value = useContext(AgentsDomainContext);
	if (!value) {
		throw new Error('useAgentsSettingsDomain: missing provider');
	}
	return value;
}

/** 读取搜索设置域 */
export function useSearchSettingsDomain(): SearchSettingsDomain {
	const value = useContext(SearchDomainContext);
	if (!value) {
		throw new Error('useSearchSettingsDomain: missing provider');
	}
	return value;
}

/** 读取能力（外部调用）设置域 */
export function useCapabilitySettingsDomain(): CapabilitySettingsDomain {
	const value = useContext(CapabilityDomainContext);
	if (!value) {
		throw new Error('useCapabilitySettingsDomain: missing provider');
	}
	return value;
}

/** 读取 MCP 设置域 */
export function useMcpSettingsDomain(): McpSettingsDomain {
	const value = useContext(McpDomainContext);
	if (!value) {
		throw new Error('useMcpSettingsDomain: missing provider');
	}
	return value;
}

/** 读取工具设置域 */
export function useToolsSettingsDomain(): ToolsSettingsDomain {
	const value = useContext(ToolsDomainContext);
	if (!value) {
		throw new Error('useToolsSettingsDomain: missing provider');
	}
	return value;
}
