/**
 * 设置域 store：按域缓存切片并对外提供选择器读取，替代逐域 context 值下发。
 * 设置字段变化只更新所属域切片引用，域外订阅者快照不变、跳过重渲染。
 */

import type { AppLocale } from '../../i18n';
import type { SettingsPageProps } from '../../types/settingsNav';
import type {
	AgentsSettingsDomain,
	CapabilitySettingsDomain,
	GeneralSettingsDomain,
	McpSettingsDomain,
	ModelsSettingsDomain,
	SearchSettingsDomain,
	ToolsSettingsDomain,
} from './settingsDomainTypes';

// 设置页完整属性（切片数据源）
type P = SettingsPageProps;

/** 单个域切片缓存槽：依赖未变时复用同一引用 */
interface SliceSlot<T> {
	/** 上次计算时的依赖快照 */
	deps: readonly unknown[] | null;
	/** 上次计算出的域切片 */
	value: T | null;
}

/** 创建空切片缓存槽 */
function createSlot<T>(): SliceSlot<T> {
	return { deps: null, value: null };
}

/** 依赖逐项比较（引用相等即视为未变） */
function sameDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
	if (a.length !== b.length) {
		return false;
	}
	for (let i = 0; i < a.length; i += 1) {
		if (a[i] !== b[i]) {
			return false;
		}
	}
	return true;
}

/** 读取域切片：依赖未变返回旧引用，变化时重算并写回缓存 */
function readSlice<T>(slot: SliceSlot<T>, compute: () => T, deps: readonly unknown[]): T {
	if (slot.value !== null && slot.deps !== null && sameDeps(slot.deps, deps)) {
		return slot.value;
	}
	const value = compute();
	slot.deps = deps;
	slot.value = value;
	return value;
}

/** 设置域 store 对外能力 */
export interface SettingsDomainStore {
	/** 写入最新设置页属性（不触发通知） */
	publish: (props: P) => void;
	/** 通知订阅者按选择器重新取快照 */
	notify: () => void;
	/** 订阅切片变化（返回取消订阅函数） */
	subscribe: (listener: () => void) => () => void;
	/** 读取通用域切片 */
	getGeneral: () => GeneralSettingsDomain;
	/** 读取模型域切片 */
	getModels: () => ModelsSettingsDomain;
	/** 读取智能体域切片 */
	getAgents: () => AgentsSettingsDomain;
	/** 读取搜索域切片 */
	getSearch: () => SearchSettingsDomain;
	/** 读取外部调用域切片 */
	getCapability: () => CapabilitySettingsDomain;
	/** 读取 MCP 域切片 */
	getMcp: () => McpSettingsDomain;
	/** 读取工具域切片 */
	getTools: () => ToolsSettingsDomain;
}

/** 创建设置域 store（以首帧属性初始化全部切片） */
export function createSettingsDomainStore(initial: P): SettingsDomainStore {
	// 最新属性：稳定回调包装读取此变量，保证始终调用最新实现
	let latest = initial;
	// 订阅者集合
	const listeners = new Set<() => void>();
	// 各域切片缓存槽
	const slots = {
		general: createSlot<GeneralSettingsDomain>(),
		models: createSlot<ModelsSettingsDomain>(),
		agents: createSlot<AgentsSettingsDomain>(),
		search: createSlot<SearchSettingsDomain>(),
		capability: createSlot<CapabilitySettingsDomain>(),
		mcp: createSlot<McpSettingsDomain>(),
		tools: createSlot<ToolsSettingsDomain>(),
	};
	// 当前切片引用（首帧由下方 publish 填充）
	let general: GeneralSettingsDomain;
	let models: ModelsSettingsDomain;
	let agents: AgentsSettingsDomain;
	let search: SearchSettingsDomain;
	let capability: CapabilitySettingsDomain;
	let mcp: McpSettingsDomain;
	let tools: ToolsSettingsDomain;

	// 上游内联回调统一转稳定引用，避免无关域变化带动域切片换引用
	const onPersistLanguage = (locale: AppLocale): void => {
		latest.onPersistLanguage?.(locale);
	};
	const onPickDefaultModel: P['onPickDefaultModel'] = (id) => {
		latest.onPickDefaultModel(id);
	};
	const onChangeColorMode: P['onChangeColorMode'] = (mode, origin) => {
		return latest.onChangeColorMode(mode, origin);
	};
	const showTransientToast: P['showTransientToast'] = (ok, text, durationMs) => {
		latest.showTransientToast?.(ok, text, durationMs);
	};
	const onChangeProviderPolicies: NonNullable<P['onChangeProviderPolicies']> = (next) => {
		latest.onChangeProviderPolicies?.(next);
	};
	const onChangeProviderIdentityOverride: NonNullable<P['onChangeProviderIdentityOverride']> = (
		providerId,
		next,
	) => {
		latest.onChangeProviderIdentityOverride?.(providerId, next);
	};
	const onChangeProviderProxyOverride: NonNullable<P['onChangeProviderProxyOverride']> = (
		providerId,
		next,
	) => {
		latest.onChangeProviderProxyOverride?.(providerId, next);
	};
	const onRefreshInheritedMcpServers: NonNullable<P['onRefreshInheritedMcpServers']> = () => {
		return latest.onRefreshInheritedMcpServers?.();
	};

	/** 写入最新属性并按依赖缓存重算各域切片 */
	const publish = (p: P): void => {
		latest = p;
		// 通用域：外观/编辑器/代理/身份等偏好
		general = readSlice(
			slots.general,
			() => ({
				shell: p.shell,
				startupWindowPreference: p.startupWindowPreference,
				onChangeStartupWindowPreference: p.onChangeStartupWindowPreference,
				chatAutoScrollEnabled: p.chatAutoScrollEnabled,
				onChangeChatAutoScrollEnabled: p.onChangeChatAutoScrollEnabled,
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
				providerPolicies: p.providerPolicies,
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
				p.chatAutoScrollEnabled,
				p.onChangeChatAutoScrollEnabled,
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
				p.providerPolicies,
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
		models = readSlice(
			slots.models,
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
		agents = readSlice(
			slots.agents,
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
		search = readSlice(
			slots.search,
			() => ({
				shell: p.shell,
				workspaceOpen: p.workspaceOpen,
				agentCustomization: p.agentCustomization,
				onChangeAgentCustomization: p.onChangeAgentCustomization,
			}),
			[p.shell, p.workspaceOpen, p.agentCustomization, p.onChangeAgentCustomization],
		);
		// 能力域：外部调用（浏览器/电脑/语音）
		capability = readSlice(
			slots.capability,
			() => ({
				shell: p.shell,
				capabilitySettings: p.capabilitySettings,
				onChangeCapabilitySettings: p.onChangeCapabilitySettings,
			}),
			[p.shell, p.capabilitySettings, p.onChangeCapabilitySettings],
		);
		// MCP 域：IDE 专属与宿主继承 server 列表/状态/动作
		mcp = readSlice(
			slots.mcp,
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
				mcpStartupTimeoutMs: p.mcpStartupTimeoutMs,
				onChangeMcpStartupTimeoutMs: p.onChangeMcpStartupTimeoutMs,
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
				p.mcpStartupTimeoutMs,
				p.onChangeMcpStartupTimeoutMs,
			],
		);
		// 工具域：编码 CLI / 语言服务器 / 调试适配器
		tools = readSlice(slots.tools, () => ({ shell: p.shell }), [p.shell]);
	};

	/** 订阅切片变化 */
	const subscribe = (listener: () => void): (() => void) => {
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	};

	/** 通知全部订阅者按选择器比对快照（快照未变的订阅者不会重渲染） */
	const notify = (): void => {
		for (const listener of [...listeners]) {
			listener();
		}
	};

	// 首帧写入属性并填充各域切片
	publish(initial);

	return {
		publish,
		notify,
		subscribe,
		getGeneral: () => general,
		getModels: () => models,
		getAgents: () => agents,
		getSearch: () => search,
		getCapability: () => capability,
		getMcp: () => mcp,
		getTools: () => tools,
	};
}
