import { useRef } from 'react';
import type { AppShellSettingsValue } from '../../../../../agent-chat/src/components/shell/appShellContexts';
import type { useSettings } from '../../../../../agent-chat/src/hooks/useSettings';

/** 设置 hook 返回类型（切片构建数据源） */
type SettingsHook = ReturnType<typeof useSettings>;

/** 切片数据源：与切片字段一一对应，仅把 openSettingsPageBase 别名换回 openSettingsPage */
export type SettingsSliceSource = Omit<AppShellSettingsValue, 'openSettingsPageBase'> & {
	openSettingsPage: SettingsHook['openSettingsPage'];
};

/** 由设置 hook 返回值构建窄切片：逐字段透传引用，保持既有 Provider 契约 */
export function buildSettingsSlice(source: SettingsSliceSource): AppShellSettingsValue {
	return {
		modelProviders: source.modelProviders,
		defaultModel: source.defaultModel,
		modelEntries: source.modelEntries,
		enabledModelIds: source.enabledModelIds,
		thinkingByModelId: source.thinkingByModelId,
		setThinkingByModelId: source.setThinkingByModelId,
		speedByModelId: source.speedByModelId,
		setSpeedByModelId: source.setSpeedByModelId,
		maxContextByModelId: source.maxContextByModelId,
		setMaxContextByModelId: source.setMaxContextByModelId,
		multimodalByModelId: source.multimodalByModelId,
		setMultimodalByModelId: source.setMultimodalByModelId,
		providerIdentity: source.providerIdentity,
		setProviderIdentity: source.setProviderIdentity,
		providerIdentityOverrides: source.providerIdentityOverrides,
		setProviderIdentityOverrides: source.setProviderIdentityOverrides,
		providerProxyOverrides: source.providerProxyOverrides,
		setProviderProxyOverrides: source.setProviderProxyOverrides,
		globalProxy: source.globalProxy,
		downloadProxy: source.downloadProxy,
		providerPolicies: source.providerPolicies,
		hasSelectedModel: source.hasSelectedModel,
		modelPickerItems: source.modelPickerItems,
		modelPillLabel: source.modelPillLabel,
		pluginRuntimeState: source.pluginRuntimeState,
		isModelVisionEnabled: source.isModelVisionEnabled,
		agentCustomization: source.agentCustomization,
		setAgentCustomization: source.setAgentCustomization,
		refreshWorkspaceDiskSkills: source.refreshWorkspaceDiskSkills,
		promptTemplates: source.promptTemplates,
		mergedAgentCustomization: source.mergedAgentCustomization,
		onChangeMergedAgentCustomization: source.onChangeMergedAgentCustomization,
		teamSettings: source.teamSettings,
		setTeamSettings: source.setTeamSettings,
		roleModelSettings: source.roleModelSettings,
		botIntegrations: source.botIntegrations,
		setBotIntegrations: source.setBotIntegrations,
		capabilitySettings: source.capabilitySettings,
		setCapabilitySettings: source.setCapabilitySettings,
		startupWindowPreference: source.startupWindowPreference,
		onChangeStartupWindowPreference: source.onChangeStartupWindowPreference,
		chatAutoScrollEnabled: source.chatAutoScrollEnabled,
		onChangeChatAutoScrollEnabled: source.onChangeChatAutoScrollEnabled,
		editorSettings: source.editorSettings,
		setEditorSettings: source.setEditorSettings,
		mcpServers: source.mcpServers,
		setMcpServers: source.setMcpServers,
		mcpStatuses: source.mcpStatuses,
		setMcpStatuses: source.setMcpStatuses,
		ideMcpServers: source.ideMcpServers,
		setIdeMcpServers: source.setIdeMcpServers,
		ideMcpStatuses: source.ideMcpStatuses,
		setIdeMcpStatuses: source.setIdeMcpStatuses,
		mcpOverrides: source.mcpOverrides,
		setMcpOverrides: source.setMcpOverrides,
		mcpStartupTimeoutMs: source.mcpStartupTimeoutMs,
		onChangeMcpStartupTimeoutMs: source.onChangeMcpStartupTimeoutMs,
		globalSkills: source.globalSkills,
		refreshGlobalSkills: source.refreshGlobalSkills,
		settingsPageOpen: source.settingsPageOpen,
		setSettingsPageOpen: source.setSettingsPageOpen,
		settingsInitialNav: source.settingsInitialNav,
		settingsOpenPending: source.settingsOpenPending,
		openSettingsPageBase: source.openSettingsPage,
		onPickDefaultModel: source.onPickDefaultModel,
		onChangeModelEntries: source.onChangeModelEntries,
		onChangeModelProviders: source.onChangeModelProviders,
		onChangeProviderIdentity: source.onChangeProviderIdentity,
		onChangeProviderIdentityOverride: source.onChangeProviderIdentityOverride,
		onChangeProviderProxyOverride: source.onChangeProviderProxyOverride,
		onChangeGlobalProxy: source.onChangeGlobalProxy,
		onChangeDownloadProxy: source.onChangeDownloadProxy,
		onChangeProviderPolicies: source.onChangeProviderPolicies,
		onChangeEditorSettings: source.onChangeEditorSettings,
		onChangeTeamSettings: source.onChangeTeamSettings,
		onChangeRoleModelSettings: source.onChangeRoleModelSettings,
		onRefreshMcpStatuses: source.onRefreshMcpStatuses,
		onRefreshMcpServers: source.onRefreshMcpServers,
		onStartMcpServer: source.onStartMcpServer,
		onStopMcpServer: source.onStopMcpServer,
		onRestartMcpServer: source.onRestartMcpServer,
		onRefreshIdeMcpStatuses: source.onRefreshIdeMcpStatuses,
		onStartIdeMcpServer: source.onStartIdeMcpServer,
		onStopIdeMcpServer: source.onStopIdeMcpServer,
		onSaveIdeMcpServer: source.onSaveIdeMcpServer,
		onDeleteIdeMcpServer: source.onDeleteIdeMcpServer,
		onToggleInheritedMcp: source.onToggleInheritedMcp,
		onChangeIdeMcpServers: source.onChangeIdeMcpServers,
		applyLoadedSettings: source.applyLoadedSettings,
	};
}

/** 切片字段浅比较：全部字段引用/值相等即视为未变化，可复用旧引用 */
export function areSettingsSlicesEqual(
	prev: AppShellSettingsValue,
	next: AppShellSettingsValue,
): boolean {
	// info 字段集合固定，数量不同直接判定变化，避免漏比新增字段
	const prevKeys = Object.keys(prev) as Array<keyof AppShellSettingsValue>;
	if (prevKeys.length !== Object.keys(next).length) {
		return false;
	}
	for (const key of prevKeys) {
		if (!Object.is(prev[key], next[key])) {
			return false;
		}
	}
	return true;
}

/** 稳定切片决策：字段全等时复用上一引用，字段变化才切换到新切片 */
export function resolveStableSettingsSlice(
	prev: AppShellSettingsValue | null,
	next: AppShellSettingsValue,
): AppShellSettingsValue {
	return prev && areSettingsSlicesEqual(prev, next) ? prev : next;
}

/**
 * 稳定设置切片：每次渲染按最新数据源重建切片，字段全等时返回上一引用。
 * 引用稳定性不依赖调用方依赖数组，无关的 chrome/workspace/theme 更新不会击穿设置消费方 memo。
 */
export function useStableSettingsSlice(source: SettingsSliceSource): AppShellSettingsValue {
	// info 缓存仅保存上一份稳定切片；更新为纯函数结果，重复渲染结果一致
	const stableRef = useRef<AppShellSettingsValue | null>(null);
	const next = buildSettingsSlice(source);
	const stable = resolveStableSettingsSlice(stableRef.current, next);
	stableRef.current = stable;
	return stable;
}
