import { startTransition, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { getDshSettingsShellStore } from '../extensions/dshRuntime/dshSettingsShellStore';
import type { SettingsNavRequest } from '../types/settingsNav';
import type { EditorSettings } from '../components/editor/EditorSettingsPanel';
import { defaultEditorSettings, migrateEditorSettingsOnLoad } from '../components/editor/EditorSettingsPanel';
import {
	DEFAULT_CAPABILITY_SETTINGS,
	normalizeCapabilitySettings,
	type CapabilitySettings,
} from '../../../../../../../shared/ide/capabilitySettings';
import { isPriceCurrency } from '../../../../../../../shared/ide/petPricing';
import type { McpServerConfig, McpServerStatus } from '../types/mcpTypes';
import {
	coerceDefaultModel,
	mergeEnabledIdsWithAllModels,
	type UserLlmProvider,
	type UserModelEntry,
} from '../utils/modelCatalog';
import {
	buildModelPickerItems,
	buildModelSelectorIndex,
	isModelVisionEnabledByIndex,
	PLUGIN_RUNTIME_REFRESH_EVENT,
	resolveModelPillLabel,
} from '../utils/modelSelectorIndex';
import {
	defaultProviderIdentitySettings,
	resolveProviderIdentitySettings,
	type ProviderIdentitySettings,
} from '../utils/providerIdentitySettings';
import {
	DEFAULT_DOWNLOAD_PROXY_SETTINGS,
	DEFAULT_GLOBAL_PROXY_SETTINGS,
	sanitizeDownloadProxySettings,
	sanitizeGlobalProxySettings,
	type DownloadProxySettings,
	type GlobalProxySettings,
	type ProviderProxyOverride,
} from '../../../../../../../shared/ide/proxySettings';
import {
	defaultAgentCustomization,
	isAnyDiskImportedSkill,
	isPlatformInheritedSkill,
	isPluginImportedCommand,
	isPluginImportedSkill,
	mergeSkillsBySlug,
	normalizeRoleModelSettings,
	type TeamSettings,
	type RoleModelSettings,
	type AgentCommand,
	type AgentCustomization,
	type AgentItemOrigin,
	type AgentRule,
	type AgentSkill,
	type AgentSubagent,
	type AgentCostGateSettings,
	type AgentBlobSettings,
	type AgentBlobBrokerSettings,
	type AgentCompactionModelThresholdEntry,
	type AgentCompactionModelThresholdsSettings,
} from '../types/agentSettingsTypes';
import type { BotIntegrationConfig } from '../types/botSettingsTypes';
import {
	normalizeProviderPoliciesSettings,
	type ProviderPoliciesSettings,
	type ProviderPolicySetting,
} from '../types/providerPolicyTypes';
import { coerceOnOffByModelId, coerceSpeedByModelId, coerceThinkingByModelId, type ThinkingLevel } from '../types/ipcTypes';
import type { ModelSpeedId } from '../../../../../../../shared/ai/modelSpeedCapability';
import type { ModelPickerItem } from '../components/menus/ModelPickerDropdown';
import type { TFunction } from '../i18n';
import { buildPluginModelPickerItems } from '../utils/modelSelectorIndex';
import { normalizeTeamSettings } from '../utils/teamPresetCatalog';
import { dedupeToolPermissionRules } from '../utils/toolPermissionRules';
import { sanitizeAgentNumericFields } from '../utils/agentNumericFieldValidation';
import {
	normalizeAccountPoolsSettings,
	normalizeAnthropicMessageThreadsSettings,
	normalizePrewalkImplementationSettings,
	normalizeResponsesWebSocketSettings,
	normalizeSubagentWorkerSettings,
} from '../utils/agentRuntimeSettings';
import type { PromptTemplateMenuItem } from '../utils/composerSlashCommands';
import {
	EMPTY_PLUGIN_RUNTIME_STATE,
	type PluginModelEntryView,
	type PluginRuntimeState,
} from '../types/pluginRuntimeTypes';
import {
	normalizeChatAutoScrollEnabled,
	normalizeStartupWindowPreference,
	readChatAutoScrollEnabled,
	writeChatAutoScrollEnabled,
	writeStartupWindowPreference,
	type StartupWindowPreference,
} from '../utils/preferencesSettings';
import {
	createSettingsDomainPersistScheduler,
	type SettingsDomainPersistScheduler,
} from '../utils/settingsDomainPersist';

/* ── Project agent slice ── */

export type ProjectAgentSliceState = {
	rules: AgentRule[];
	skills: AgentSkill[];
	subagents: AgentSubagent[];
};

export const EMPTY_PROJECT_AGENT: ProjectAgentSliceState = { rules: [], skills: [], subagents: [] };

/** 成本闸分区宽松归一（非法形状/数值回落 0=不限，与主进程 normalizeBudgetUsd 同语义） */
function sanitizeCostGate(raw: unknown): AgentCostGateSettings | undefined {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return undefined;
	}
	const section = raw as {
		currency?: unknown;
		sessionBudget?: unknown;
		dailyBudget?: unknown;
		sessionBudgetUsd?: unknown;
		dailyBudgetUsd?: unknown;
	};
	const toBudget = (v: unknown): number | undefined =>
		typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
	return {
		currency: isPriceCurrency(section.currency) ? section.currency : 'USD',
		sessionBudget: toBudget(section.sessionBudget ?? section.sessionBudgetUsd),
		dailyBudget: toBudget(section.dailyBudget ?? section.dailyBudgetUsd),
	};
}

/** blob 外置分区宽松归一（非法形状回落关闭 + 缺省 TTL，与主进程 parseBlobDomain 同语义） */
function sanitizeBlob(raw: unknown): AgentBlobSettings | undefined {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return undefined;
	}
	const section = raw as { enabled?: unknown; ttlHours?: unknown };
	return {
		enabled: section.enabled === true,
		ttlHours:
			typeof section.ttlHours === 'number' && Number.isFinite(section.ttlHours) && section.ttlHours > 0
				? Math.floor(section.ttlHours)
				: 168,
	};
}

/** 图像外链托管分区宽松归一（非法形状回落关闭 + 缺省优先级，与主进程同语义） */
function sanitizeBlobBroker(raw: unknown): AgentBlobBrokerSettings | undefined {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return undefined;
	}
	const section = raw as {
		enabled?: unknown;
		priority?: unknown;
		providerFiles?: unknown;
		selfHosted?: unknown;
		cacheCapacityBytes?: unknown;
		ttlHours?: unknown;
	};
	const allowed = new Set(['provider-files', 'self-hosted', 'anonymous']);
	const priority = Array.isArray(section.priority)
		? section.priority.filter(
				(item): item is 'provider-files' | 'self-hosted' | 'anonymous' =>
					typeof item === 'string' && allowed.has(item),
			)
		: [];
	const files =
		section.providerFiles && typeof section.providerFiles === 'object'
			? (section.providerFiles as { openai?: unknown; anthropic?: unknown })
			: {};
	const hosted =
		section.selfHosted && typeof section.selfHosted === 'object'
			? (section.selfHosted as { endpoint?: unknown; token?: unknown; fieldName?: unknown })
			: {};
	return {
		enabled: section.enabled === true,
		// info 缺省优先级不含匿名图床（与主进程运行时设置同一真源，fail closed）
		priority: priority.length > 0 ? [...new Set(priority)] : ['provider-files', 'self-hosted'],
		providerFiles: {
			openai: files.openai !== false,
			anthropic: files.anthropic !== false,
		},
		selfHosted: {
			endpoint: typeof hosted.endpoint === 'string' ? hosted.endpoint : '',
			token: typeof hosted.token === 'string' ? hosted.token : '',
			fieldName:
				typeof hosted.fieldName === 'string' && hosted.fieldName.trim().length > 0
					? hosted.fieldName.trim()
					: 'file',
		},
		cacheCapacityBytes:
			typeof section.cacheCapacityBytes === 'number' &&
			Number.isFinite(section.cacheCapacityBytes) &&
			section.cacheCapacityBytes >= 0
				? Math.floor(section.cacheCapacityBytes)
				: 268435456,
		ttlHours:
			typeof section.ttlHours === 'number' &&
			Number.isFinite(section.ttlHours) &&
			section.ttlHours >= 0
				? Math.floor(section.ttlHours)
				: 168,
	};
}

/**
 * 按模型压缩阈值分区宽松归一（非法形状/条目剔除；enabled 布尔化）：
 * 条目须 match 非空且 threshold/fixedTokens 至少一个为正有限数（数字字段钳制正有限数）。
 * enabled=false 时仍保留合法条目（关闭仅停用覆盖，不丢已配数据；主进程关闭态不读条目，零行为差异）。
 */
function sanitizeCompactionModelThresholds(raw: unknown): AgentCompactionModelThresholdsSettings | undefined {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return undefined;
	}
	const section = raw as { enabled?: unknown; entries?: unknown };
	const entries: AgentCompactionModelThresholdEntry[] = [];
	if (Array.isArray(section.entries)) {
		for (const rawEntry of section.entries) {
			if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
				continue;
			}
			const record = rawEntry as { match?: unknown; threshold?: unknown; fixedTokens?: unknown };
			if (typeof record.match !== 'string' || record.match.trim().length === 0) {
				continue;
			}
			const entry: AgentCompactionModelThresholdEntry = { match: record.match };
			if (typeof record.threshold === 'number' && Number.isFinite(record.threshold) && record.threshold > 0) {
				entry.threshold = record.threshold;
			}
			if (typeof record.fixedTokens === 'number' && Number.isFinite(record.fixedTokens) && record.fixedTokens > 0) {
				entry.fixedTokens = record.fixedTokens;
			}
			if (entry.threshold === undefined && entry.fixedTokens === undefined) {
				continue;
			}
			entries.push(entry);
		}
	}
	return { enabled: section.enabled === true, entries };
}

/**
 * 插件模型条目宽进窄出（字段类型校验，非法条目丢弃；description 仅合法字符串保留）
 */
function coercePluginModelEntry(raw: unknown): PluginModelEntryView | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return null;
	}
	const r = raw as Partial<PluginModelEntryView>;
	if (typeof r.id !== 'string' || r.id.length === 0) {
		return null;
	}
	if (typeof r.provider !== 'string' || typeof r.providerName !== 'string' || typeof r.modelName !== 'string') {
		return null;
	}
	return {
		id: r.id,
		provider: r.provider,
		providerName: r.providerName,
		modelName: r.modelName,
		...(typeof r.description === 'string' ? { description: r.description } : {}),
	};
}

/**
 * 归一化插件运行态 RPC 响应：错误对象（{ok:false,error}）或缺字段的降级响应
 * 一律回落空态，防止下游 mergeSkillsBySlug 对非数组迭代抛错导致整树崩溃
 */
function coercePluginRuntimeState(next: unknown): PluginRuntimeState {
	if (!next || typeof next !== 'object') {
		return EMPTY_PLUGIN_RUNTIME_STATE;
	}
	const r = next as Partial<PluginRuntimeState> & { ok?: unknown };
	if (r.ok === false) {
		return EMPTY_PLUGIN_RUNTIME_STATE;
	}
	return {
		plugins: Array.isArray(r.plugins) ? r.plugins : [],
		skills: Array.isArray(r.skills) ? r.skills : [],
		commands: Array.isArray(r.commands) ? r.commands : [],
		mcpServers: Array.isArray(r.mcpServers) ? r.mcpServers : [],
		// info 插件模型逐条目宽进窄出（非法条目丢弃），数组缺省 []
		models: Array.isArray(r.models)
			? r.models
					.map(coercePluginModelEntry)
					.filter((entry): entry is PluginModelEntryView => entry !== null)
			: [],
	};
}

function scheduleIdleWorkspaceLoad(fn: () => void): () => void {
	if (typeof window === 'undefined') {
		fn();
		return () => {};
	}
	if (typeof window.requestIdleCallback === 'function') {
		const id = window.requestIdleCallback(() => fn(), { timeout: 1500 });
		return () => window.cancelIdleCallback?.(id);
	}
	const id = window.setTimeout(fn, 120);
	return () => window.clearTimeout(id);
}

export type LoadedSettingsSnapshot = {
	providerIdentity?: ProviderIdentitySettings;
	/** 全局网络代理设置（快照顶层 proxySettings 键） */
	proxySettings?: GlobalProxySettings;
	/** 本地下载代理设置（快照顶层 downloadProxySettings 键） */
	downloadProxySettings?: DownloadProxySettings;
	defaultModel?: string;
	models?: {
		providers?: UserLlmProvider[];
		entries?: UserModelEntry[];
		enabledIds?: string[];
		thinkingByModelId?: Record<string, unknown>;
		/** per-model 速度档（模型选择器写入；发送时拼接到条目 id 尾部，主进程解析为服务等级） */
		speedByModelId?: Record<string, unknown>;
		maxContextByModelId?: Record<string, unknown>;
		/** 模型条目「多模态模型」开关（模型选择器写入；开启后该条目按视觉模型处理） */
		multimodalByModelId?: Record<string, unknown>;
		/** 平台（openclaw）只读提供商的身份预设覆盖（key=ocp-<账户id>；本地提供商覆盖存 providers 内，不走此域） */
		providerIdentityOverrides?: Record<string, ProviderIdentitySettings>;
	/** 平台（openclaw）只读提供商的代理覆盖（key=ocp-<账户id>；本地提供商代理存 providers 内，不走此域） */
	providerProxyOverrides?: Record<string, ProviderProxyOverride>;
	};
	agent?: AgentCustomization;
	editor?: Partial<EditorSettings>;
	team?: TeamSettings;
	/** 辅助角色模型（标题/记忆/摘要；空 = 继承会话模型） */
	roleModels?: RoleModelSettings;
	/** IDE 专属 MCP（洋葱圈外圈）：ideServers 仅存 IDE 专属项；overrides 为继承 server 的 IDE 级启停覆盖；startupTimeoutMs 为启动窗口毫秒数 */
	mcp?: {
		ideServers?: McpServerConfig[];
		overrides?: Record<string, boolean>;
		startupTimeoutMs?: unknown;
	};
	bots?: {
		integrations?: BotIntegrationConfig[];
	};
	/** 工具能力设置（浏览器引擎 + 电脑操作开关） */
	capabilities?: CapabilitySettings;
	/** 偏好设置（默认启动窗口等） */
	preferences?: {
		startupWindow?: unknown;
		/** 会话自动滚动开关（缺省开启） */
		chatAutoScroll?: unknown;
	};
	/** provider 级策略（停用原因 / 登录风险；缺省不影响既有行为） */
	providerPolicies?: ProviderPoliciesSettings;
};

export function tagProjectOrigin<T extends { origin?: AgentItemOrigin }>(items: T[] | undefined): T[] {
	return (items ?? []).map((x) => ({ ...x, origin: 'project' as const }));
}

/* ── Hook ── */

export function useSettings(
	shell: NonNullable<Window['yunaShell']> | undefined,
	t: TFunction,
	/** info 当前工作区路径：项目切片与磁盘技能按工作区存取，切换时触发重载 */
	workspace?: string | null,
) {
	// ── Model state ──
	const [modelProviders, setModelProviders] = useState<UserLlmProvider[]>([]);
	const [defaultModel, setDefaultModel] = useState('');
	const [modelEntries, setModelEntries] = useState<UserModelEntry[]>([]);
	const [enabledModelIds, setEnabledModelIds] = useState<string[]>([]);
	const [thinkingByModelId, setThinkingByModelId] = useState<Record<string, ThinkingLevel>>({});
	// info per-model 速度档：模型选择器写入，发送时拼 `:<speed>` 后缀（主进程解析为服务等级）
	const [speedByModelId, setSpeedByModelId] = useState<Record<string, ModelSpeedId>>({});
	const [maxContextByModelId, setMaxContextByModelId] = useState<Record<string, boolean>>({});
	// info 多模态模型开关：per-model 布尔表，缺省关闭（仅显式开启才让图片走多模态通道）
	const [multimodalByModelId, setMultimodalByModelId] = useState<Record<string, boolean>>({});
	const [providerIdentity, setProviderIdentity] = useState<ProviderIdentitySettings>(() => defaultProviderIdentitySettings());
	// info 平台（openclaw）只读提供商的身份预设覆盖层（key=ocp-<账户id>）：平台提供商本体只读，覆盖单独落盘
	const [providerIdentityOverrides, setProviderIdentityOverrides] = useState<Record<string, ProviderIdentitySettings>>({});
	// info 平台（openclaw）只读提供商的代理覆盖层（key=ocp-<账户id>）：主进程按同键消费（models.providerProxyOverrides）
	const [providerProxyOverrides, setProviderProxyOverrides] = useState<Record<string, ProviderProxyOverride>>({});
	// info 全局网络代理设置（通用面板持久化域：proxySettings）
	const [globalProxy, setGlobalProxy] = useState<GlobalProxySettings>(() => ({ ...DEFAULT_GLOBAL_PROXY_SETTINGS }));
	// info 本地下载代理设置（通用面板持久化域：downloadProxySettings）
	const [downloadProxy, setDownloadProxy] = useState<DownloadProxySettings>(() => ({ ...DEFAULT_DOWNLOAD_PROXY_SETTINGS }));
	// info provider 级策略（停用原因 / 登录风险；缺省空表零行为变化）
	const [providerPolicies, setProviderPolicies] = useState<ProviderPoliciesSettings>({});

	// ── Agent customization ──
	const [agentCustomization, setAgentCustomization] = useState<AgentCustomization>(() => defaultAgentCustomization());
	const [projectAgentSlice, setProjectAgentSlice] = useState<ProjectAgentSliceState>(EMPTY_PROJECT_AGENT);
	const [workspaceDiskSkills, setWorkspaceDiskSkills] = useState<AgentSkill[]>([]);
	const [diskSkillsRefreshTicker, setDiskSkillsRefreshTicker] = useState(0);
	/** 上次加载磁盘技能时的工作区（仅工作区变化时清空防串项目） */
	const prevDiskSkillsWorkspaceRef = useRef<string | null | undefined>(undefined);
	const [pluginRuntimeState, setPluginRuntimeState] = useState<PluginRuntimeState>(EMPTY_PLUGIN_RUNTIME_STATE);
	const [pluginRuntimeRefreshTicker, setPluginRuntimeRefreshTicker] = useState(0);

	// ── Editor / MCP ──
	const [editorSettings, setEditorSettings] = useState<EditorSettings>(() => defaultEditorSettings());
	const [mcpServers, setMcpServers] = useState<McpServerConfig[]>([]);
	const [mcpStatuses, setMcpStatuses] = useState<McpServerStatus[]>([]);
	// info IDE 专属 MCP（洋葱圈外圈）：仅存 IDE 专属项，运行时经 /ide/mcp/rpc 管理
	const [ideMcpServers, setIdeMcpServers] = useState<McpServerConfig[]>([]);
	const [ideMcpStatuses, setIdeMcpStatuses] = useState<McpServerStatus[]>([]);
	// info 继承 server 的 IDE 级启停覆盖（洋葱圈覆盖层，key 为 server id）
	const [mcpOverrides, setMcpOverrides] = useState<Record<string, boolean>>({});
	// info MCP 启动窗口毫秒数（undefined = 未配置，后端走默认 250ms；0 = 等待全部连接落定）
	const [mcpStartupTimeoutMs, setMcpStartupTimeoutMs] = useState<number | undefined>(undefined);
	// info 继承自宿主平台的 Skills（洋葱圈内圈只读引用）
	const [globalSkills, setGlobalSkills] = useState<AgentSkill[]>([]);
	const [globalSkillsRefreshTicker, setGlobalSkillsRefreshTicker] = useState(0);
	// info IDE 专属 server 启动自动连接标记（首次加载到持久化配置后仅执行一次）
	const ideAutoConnectDoneRef = useRef(false);
	const [teamSettings, setTeamSettings] = useState<TeamSettings>({
		...normalizeTeamSettings(undefined),
	});
	// info 辅助角色模型（标题/记忆/摘要；空 = 继承会话模型）
	const [roleModelSettings, setRoleModelSettings] = useState<RoleModelSettings>({});
	const [botIntegrations, setBotIntegrations] = useState<BotIntegrationConfig[]>([]);
	// info 能力设置（浏览器引擎 + 电脑操作开关）：与常驻设置域同源持久化（capabilities 子键）
	const [capabilitySettings, setCapabilitySettingsState] = useState<CapabilitySettings>(
		DEFAULT_CAPABILITY_SETTINGS,
	);
	// info 偏好设置：默认启动窗口（system=跟随上次关闭，agent/editor=固定窗口）
	const [startupWindowPreference, setStartupWindowPreference] = useState<StartupWindowPreference>('system');
	// info 偏好设置：会话自动滚动开关（默认开启；关闭后聊天主视口不再自动贴底）
	const [chatAutoScrollEnabled, setChatAutoScrollEnabled] = useState<boolean>(() => readChatAutoScrollEnabled());

	// ── Settings page UI ──
	const [settingsPageOpen, setSettingsPageOpen] = useState(false);
	// info 设置页初始导航请求（旧导航 id 经 SettingsPage 内重定向映射解析）
	const [settingsInitialNav, setSettingsInitialNav] = useState<SettingsNavRequest>('general');
	const [settingsOpenPending, startSettingsOpenTransition] = useTransition();

	// info 官方 sidebar.settings store seat 对话框开合联动（官方 shell 对 store 的响应语义）：
	//      插件 openSection(id) 在设置页关闭时同样要求弹出设置对话框（分区落点由
	//      SettingsPageContent 消费快照 activeId）；用户正常打开（gear）不写 store，不误触发
	const settingsShellStore = getDshSettingsShellStore();
	const settingsShellOpen = useSyncExternalStore(
		settingsShellStore.subscribe,
		settingsShellStore.getSnapshot,
		settingsShellStore.getSnapshot,
	);
	useEffect(() => {
		if (settingsShellOpen.open && settingsShellOpen.activeId && !settingsPageOpen && !settingsOpenPending) {
			startSettingsOpenTransition(() => {
				setSettingsPageOpen(true);
			});
		}
	}, [settingsShellOpen, settingsPageOpen, settingsOpenPending]);

	// info 磁盘命令（.yuna/commands/*.md 项目级+用户级；并入命令清单，设置域同名优先）
	const [diskCommands, setDiskCommands] = useState<AgentCommand[]>([]);

	// ── Derived ──
	const hasSelectedModel = useMemo(() => defaultModel.trim().length > 0, [defaultModel]);

	const mergedAgentCustomization = useMemo((): AgentCustomization => {
		const persistedSkills = [...(agentCustomization.skills ?? []), ...projectAgentSlice.skills];
		// info 洋葱圈合并顺序：global（内圈继承）→ plugin → persisted → disk（后位覆盖前位）
		const inheritedThenPluginSkills = mergeSkillsBySlug(globalSkills, pluginRuntimeState.skills);
		const pluginThenPersistedSkills = mergeSkillsBySlug(inheritedThenPluginSkills, persistedSkills);
		const diskSkills =
			workspaceDiskSkills.length > 0
				? mergeSkillsBySlug(pluginThenPersistedSkills, workspaceDiskSkills)
				: pluginThenPersistedSkills;
		// 应用磁盘 skill 的启用/禁用覆盖
		const overrides = agentCustomization.diskSkillEnabledOverrides ?? {};
		// 应用继承 skill 的 IDE 级启用/禁用覆盖（未设置时跟随平台全局状态）
		const inheritedOverrides = agentCustomization.inheritedSkillOverrides ?? {};
		const skills = diskSkills.map((s) => {
			if (isPlatformInheritedSkill(s)) {
				const slug = s.slug.trim().toLowerCase();
				if (slug in inheritedOverrides) {
					return { ...s, enabled: inheritedOverrides[slug] };
				}
				return s;
			}
			if (!isAnyDiskImportedSkill(s)) return s;
			const slug = s.slug.trim().toLowerCase();
			if (slug in overrides) {
				return { ...s, enabled: overrides[slug] };
			}
			return s;
		});
		return {
			...agentCustomization,
			rules: [...(agentCustomization.rules ?? []), ...projectAgentSlice.rules],
			skills,
			subagents: [...(agentCustomization.subagents ?? []), ...projectAgentSlice.subagents],
			commands: [
				...(agentCustomization.commands ?? []),
				...pluginRuntimeState.commands,
				// info 磁盘命令补位（.yuna/commands/*.md；设置域/插件同名优先）
				...diskCommands,
			],
		};
	}, [agentCustomization, projectAgentSlice, workspaceDiskSkills, pluginRuntimeState, globalSkills, diskCommands]);

	// ── 设置域即时持久化基础设施 ──
	// info 写出函数经 ref 读取最新 shell，避免调度器因 shell 引用变化而重建
	const settingsWriteRef = useRef<((payload: Record<string, unknown>) => void) | null>(null);
	settingsWriteRef.current = (payload) => {
		if (!shell) {
			return;
		}
		try {
			void shell.invoke('settings:set', payload).catch(() => undefined);
		} catch {
			/* ignore */
		}
	};
	// info 各设置域延迟落盘调度器：按域分桶合并高频变更，避免请求风暴
	const domainPersistSchedulerRef = useRef<SettingsDomainPersistScheduler | null>(null);
	if (!domainPersistSchedulerRef.current) {
		domainPersistSchedulerRef.current = createSettingsDomainPersistScheduler({
			write: (payload) => settingsWriteRef.current?.(payload),
			delayMs: 500,
		});
	}

	// info 设置域延迟批量落盘：静止 500ms 后把该域最新 payload 写入 settings:set，
	// 让各设置域变更不再依赖"关闭设置页"时机（沿用外观域的即时持久化模式）
	const persistDomainDebounced = useCallback(
		(domain: string, payload: Record<string, unknown>) => {
			if (!shell) {
				return;
			}
			domainPersistSchedulerRef.current?.schedule(domain, payload);
		},
		[shell]
	);

	// info 卸载时 flush 未落盘的 debounce payload（页面卸载后 timer 不再执行，直接补写防丢）
	useEffect(() => {
		return () => {
			domainPersistSchedulerRef.current?.dispose();
		};
	}, []);

	// info 关闭设置页即 flush 剩余域写入（不等 500ms 合并窗口，避免立刻关窗丢最后一次编辑）
	const prevSettingsPageOpenRef = useRef(settingsPageOpen);
	useEffect(() => {
		const wasOpen = prevSettingsPageOpenRef.current;
		prevSettingsPageOpenRef.current = settingsPageOpen;
		if (wasOpen && !settingsPageOpen) {
			domainPersistSchedulerRef.current?.flush();
		}
	}, [settingsPageOpen]);

	const onChangeMergedAgentCustomization = useCallback(
		(next: AgentCustomization) => {
			// info 整包清洗数值字段：非法值不进入状态与保存链路
			const cleaned = sanitizeAgentNumericFields(next);
			const ur = cleaned.rules?.filter((r) => (r.origin ?? 'user') !== 'project') ?? [];
			const pr = cleaned.rules?.filter((r) => r.origin === 'project') ?? [];
			const skillsPersist = (cleaned.skills ?? []).filter(
				(s) => !isAnyDiskImportedSkill(s) && !isPluginImportedSkill(s) && !isPlatformInheritedSkill(s)
			);
			const us = skillsPersist.filter((s) => (s.origin ?? 'user') !== 'project');
			const ps = skillsPersist.filter((s) => s.origin === 'project');
			const ua = cleaned.subagents?.filter((s) => (s.origin ?? 'user') !== 'project') ?? [];
			const pa = cleaned.subagents?.filter((s) => s.origin === 'project') ?? [];
			const commandsPersist = (cleaned.commands ?? []).filter((command) => !isPluginImportedCommand(command));
			setAgentCustomization({
				...cleaned,
				rules: ur,
				skills: us,
				subagents: ua,
				commands: commandsPersist,
			});
			const proj: ProjectAgentSliceState = { rules: pr, skills: ps, subagents: pa };
			setProjectAgentSlice(proj);
			// info 主进程按全局工作区存储自判归属（无工作区返回 no-workspace），渲染层不重复以本地状态拦截
			if (shell) {
				void shell.invoke('workspaceAgent:set', proj);
			}
			// info 用户级切片（规则/技能/子代理/命令/权限等）即时落盘，不再依赖关闭设置页时机
			persistDomainDebounced('agent', {
				agent: {
					importThirdPartyConfigs: true,
					rules: ur,
					skills: us,
					manualSkills: cleaned.manualSkills ?? [],
					subagents: ua,
					commands: commandsPersist,
					shellPermissionMode: cleaned.shellPermissionMode,
					confirmShellCommands: cleaned.confirmShellCommands,
					skipSafeShellCommandsConfirm: cleaned.skipSafeShellCommandsConfirm,
					confirmWritesBeforeExecute: cleaned.confirmWritesBeforeExecute,
					referencesEditable: cleaned.referencesEditable,
					maxConsecutiveMistakes: cleaned.maxConsecutiveMistakes,
					mistakeLimitEnabled: cleaned.mistakeLimitEnabled,
					backgroundForkAgent: cleaned.backgroundForkAgent,
					ptyChannelEnabled: cleaned.ptyChannelEnabled,
					backgroundCommandEnabled: cleaned.backgroundCommandEnabled,
					serviceChannelEnabled: cleaned.serviceChannelEnabled,
					serviceRegistryLimit: cleaned.serviceRegistryLimit,
					maxToolRounds: cleaned.maxToolRounds,
					roundHardTimeoutMs: cleaned.roundHardTimeoutMs,
					toolApprovalIdleTimeoutMs: cleaned.toolApprovalIdleTimeoutMs,
					askTimeoutSeconds: cleaned.askTimeoutSeconds,
					// info 并发上限数值字段随 agent 域落盘，主进程每轮读取即时生效
					workpoolMaxConcurrency: cleaned.workpoolMaxConcurrency,
					providerMaxConcurrency: cleaned.providerMaxConcurrency,
					askNotifyEnabled: cleaned.askNotifyEnabled,
					askReadAloud: cleaned.askReadAloud,
					cacheWarmingMode: cleaned.cacheWarmingMode,
					toolPermissionRules: dedupeToolPermissionRules(cleaned.toolPermissionRules ?? []),
					shouldAvoidPermissionPrompts: cleaned.shouldAvoidPermissionPrompts,
					// info 意外停检测模式随 agent 域落盘，主进程续跑调度即时读取
					unexpectedStopDetection: cleaned.unexpectedStopDetection,
					memoryExtraction: cleaned.memoryExtraction,
					diskSkillEnabledOverrides: cleaned.diskSkillEnabledOverrides,
					inheritedSkillOverrides: cleaned.inheritedSkillOverrides,
					capabilitySourceOverrides: cleaned.capabilitySourceOverrides,
					skillProviderOverrides: cleaned.skillProviderOverrides,
					costGate: cleaned.costGate,
					blob: cleaned.blob,
					blobBroker: cleaned.blobBroker,
					stableKnowledge: cleaned.stableKnowledge,
					restrictedFolders: cleaned.restrictedFolders ?? [],
					compactionModelThresholds: cleaned.compactionModelThresholds,
					// info 每模型提示配置随 agent 域持久化（无 UI 面板时可由设置文件/接口直接写入）
					modelPromptTemplates: cleaned.modelPromptTemplates,
					modelDelegationTiers: cleaned.modelDelegationTiers,
					// info 传输 / worker / prewalk / 账户池设置随 agent 域落盘，保存后读取点即时生效
					responsesWebSocket: cleaned.responsesWebSocket,
					anthropicMessageThreads: cleaned.anthropicMessageThreads,
					subagentWorker: cleaned.subagentWorker,
					prewalkImplementation: cleaned.prewalkImplementation,
					accountPools: cleaned.accountPools,
				},
			});
		},
		[shell, persistDomainDebounced]
	);

	// info 模型选择器索引：条目/启用/提供商变化时重建一次，后续查找与选择均 O(1)
	const modelSelectorIndex = useMemo(
		() => buildModelSelectorIndex(modelEntries, enabledModelIds, modelProviders),
		[modelEntries, enabledModelIds, modelProviders]
	);

	const modelPickerItems = useMemo(
		(): ModelPickerItem[] => [
			// info 用户模型在前，插件模型以「插件模型」分组追加在后（本阶段仅展示不可选）
			...buildModelPickerItems(modelSelectorIndex, t),
			...buildPluginModelPickerItems(pluginRuntimeState.models),
		],
		[modelSelectorIndex, t, pluginRuntimeState.models]
	);

	const modelPillLabel = useMemo(
		() => resolveModelPillLabel(modelSelectorIndex, defaultModel, t),
		[modelSelectorIndex, defaultModel, t]
	);

	/**
	 * 判定模型是否启用多模态（视觉）输入：
	 * 1) 模型选择器「多模态模型」开关（models.multimodalByModelId）显式开启 → 直接视为支持图片；
	 * 2) 否则回落到条目 supportsVision（openclaw 账户 enableVision 桥接透写）
	 */
	const isModelVisionEnabled = useCallback(
		(modelId: string): boolean =>
			isModelVisionEnabledByIndex(modelSelectorIndex, multimodalByModelId, modelId),
		[modelSelectorIndex, multimodalByModelId],
	);

	// ── Callbacks ──
	/** 打开设置页（nav 可为新导航 id 或旧导航 id，重定向在设置页内解析） */
	const openSettingsPage = useCallback((nav: SettingsNavRequest) => {
		startSettingsOpenTransition(() => {
			setSettingsInitialNav(nav);
			setSettingsPageOpen(true);
		});
	}, []);

	const onPickDefaultModel = useCallback(
		async (id: string) => {
			setDefaultModel(id);
			if (shell) {
				await shell.invoke('settings:set', { defaultModel: id });
			}
		},
		[shell]
	);

	const onChangeModelEntries = useCallback((entries: UserModelEntry[]) => {
		setModelEntries(entries);
		setEnabledModelIds((prev) => mergeEnabledIdsWithAllModels(entries, prev));
	}, []);

	const onChangeModelProviders = useCallback(
		(providers: UserLlmProvider[]) => {
			setModelProviders(providers);
			// info 模型提供方（含 apiKey/baseURL）变更即时落盘，避免不关设置页退出丢失
			persistDomainDebounced('models:providers', { models: { providers } });
		},
		[persistDomainDebounced]
	);

	// info enabledModelIds 跟随持久化（首帧跳过）：entries/thinking 联动与面板开关均汇入此 state，统一兜底落盘
	const enabledIdsPersistSigRef = useRef<string | null>(null);
	useEffect(() => {
		const sig = JSON.stringify(enabledModelIds);
		const prevSig = enabledIdsPersistSigRef.current;
		enabledIdsPersistSigRef.current = sig;
		if (prevSig === null || prevSig === sig) {
			return;
		}
		persistDomainDebounced('models:enabledIds', { models: { enabledIds: enabledModelIds } });
	}, [enabledModelIds, persistDomainDebounced]);

	// info modelEntries 变更即时落盘（enabledIds 由上方跟随 effect 兜底）
	const modelEntriesPersistSigRef = useRef<string | null>(null);
	useEffect(() => {
		const sig = JSON.stringify(modelEntries);
		const prevSig = modelEntriesPersistSigRef.current;
		modelEntriesPersistSigRef.current = sig;
		if (prevSig === null || prevSig === sig) {
			return;
		}
		persistDomainDebounced('models:entries', { models: { entries: modelEntries } });
	}, [modelEntries, persistDomainDebounced]);

	// info providerIdentity 变更即时落盘（对外提供包装回调替代裸 setState 接线）
	const onChangeProviderIdentity = useCallback(
		(next: ProviderIdentitySettings) => {
			setProviderIdentity(next);
			persistDomainDebounced('providerIdentity', { providerIdentity: next });
		},
		[persistDomainDebounced]
	);

	// info 平台提供商身份覆盖变更即时落盘：inherit 传 undefined 删除该键，其余整包写入
	const onChangeProviderIdentityOverride = useCallback(
		(providerId: string, next: ProviderIdentitySettings | undefined) => {
			setProviderIdentityOverrides((prev) => {
				if (next === undefined) {
					if (!(providerId in prev)) {
						return prev;
					}
					const rest = { ...prev };
					delete rest[providerId];
					persistDomainDebounced('models:providerIdentityOverrides', {
						models: { providerIdentityOverrides: rest },
					});
					return rest;
				}
				const merged = { ...prev, [providerId]: next };
				persistDomainDebounced('models:providerIdentityOverrides', {
					models: { providerIdentityOverrides: merged },
				});
				return merged;
			});
		},
		[persistDomainDebounced]
	);

	// info 平台提供商代理覆盖变更即时落盘：inherit/清空传 undefined 删除该键，其余整包写入
	const onChangeProviderProxyOverride = useCallback(
		(providerId: string, next: ProviderProxyOverride | undefined) => {
			setProviderProxyOverrides((prev) => {
				if (next === undefined) {
					if (!(providerId in prev)) {
						return prev;
					}
					const rest = { ...prev };
					delete rest[providerId];
					persistDomainDebounced('models:providerProxyOverrides', {
						models: { providerProxyOverrides: rest },
					});
					return rest;
				}
				const merged = { ...prev, [providerId]: next };
				persistDomainDebounced('models:providerProxyOverrides', {
					models: { providerProxyOverrides: merged },
				});
				return merged;
			});
		},
		[persistDomainDebounced]
	);

	// info editorSettings 变更即时落盘
	const onChangeEditorSettings = useCallback(
		(next: EditorSettings) => {
			setEditorSettings(next);
			persistDomainDebounced('editor', { editor: next });
		},
		[persistDomainDebounced]
	);

	// info 全局代理设置变更即时落盘（与关闭设置页时的全量保存配合）
	const onChangeGlobalProxy = useCallback(
		(next: GlobalProxySettings) => {
			setGlobalProxy(next);
			persistDomainDebounced('proxySettings', { proxySettings: next });
		},
		[persistDomainDebounced]
	);

	// info 本地下载代理设置变更即时落盘
	const onChangeDownloadProxy = useCallback(
		(next: DownloadProxySettings) => {
			setDownloadProxy(next);
			persistDomainDebounced('downloadProxySettings', { downloadProxySettings: next });
		},
		[persistDomainDebounced]
	);

	// info provider 级策略变更即时落盘（停用原因 / 登录风险）
	// info 删除的 provider 键以 null 落盘：设置域浅合并会保留旧键，主进程读侧把 null 归一为未配置
	const onChangeProviderPolicies = useCallback(
		(next: ProviderPoliciesSettings) => {
			const normalized = normalizeProviderPoliciesSettings(next);
			const patch: Record<string, ProviderPolicySetting | null> = { ...normalized };
			for (const providerId of Object.keys(providerPolicies)) {
				if (!(providerId in normalized)) {
					patch[providerId] = null;
				}
			}
			setProviderPolicies(normalized);
			persistDomainDebounced('providerPolicies', { providerPolicies: patch });
		},
		[persistDomainDebounced, providerPolicies]
	);

	// info teamSettings 变更即时落盘
	const onChangeTeamSettings = useCallback(
		(next: TeamSettings) => {
			setTeamSettings(next);
			persistDomainDebounced('team', { team: next });
		},
		[persistDomainDebounced]
	);

	// info 辅助角色模型变更即时落盘
	const onChangeRoleModelSettings = useCallback(
		(next: RoleModelSettings) => {
			setRoleModelSettings(next);
			persistDomainDebounced('roleModels', { roleModels: next });
		},
		[persistDomainDebounced]
	);

	// info 能力设置变更即时落盘（浏览器引擎 / 电脑操作开关）
	const setCapabilitySettings = useCallback(
		(next: CapabilitySettings) => {
			const normalized = normalizeCapabilitySettings(next);
			setCapabilitySettingsState(normalized);
			persistDomainDebounced('capabilities', { capabilities: normalized });
		},
		[persistDomainDebounced]
	);

	// info 默认启动窗口偏好变更：preferences 域即时落盘 + 本地缓存同步双写（首帧防闪切）
	const onChangeStartupWindowPreference = useCallback(
		(next: StartupWindowPreference) => {
			setStartupWindowPreference(next);
			writeStartupWindowPreference(next);
			persistDomainDebounced('preferences', { preferences: { startupWindow: next } });
		},
		[persistDomainDebounced]
	);

	// info 会话自动滚动开关变更：preferences 域即时落盘 + 本地缓存同步双写（首帧防闪切）
	const onChangeChatAutoScrollEnabled = useCallback(
		(next: boolean) => {
			const normalized = normalizeChatAutoScrollEnabled(next);
			setChatAutoScrollEnabled(normalized);
			writeChatAutoScrollEnabled(normalized);
			persistDomainDebounced('preferences', { preferences: { chatAutoScroll: normalized } });
		},
		[persistDomainDebounced]
	);

	const onRefreshMcpStatuses = useCallback(async () => {
		if (!shell) return;
		const r = (await shell.invoke('mcp:getStatuses')) as { statuses?: McpServerStatus[] } | undefined;
		setMcpStatuses(r?.statuses ?? []);
	}, [shell]);

	// info 重拉宿主 MCP 服务器列表（MCP 市场安装成功后刷新镜像）
	const onRefreshMcpServers = useCallback(async () => {
		if (!shell) return;
		const r = (await shell.invoke('mcp:getServers')) as { servers?: McpServerConfig[] } | undefined;
		setMcpServers(r?.servers ?? []);
	}, [shell]);

	const onStartMcpServer = useCallback(async (id: string) => {
		if (!shell) return;
		await shell.invoke('mcp:startServer', id);
		await onRefreshMcpStatuses();
	}, [shell, onRefreshMcpStatuses]);

	const onStopMcpServer = useCallback(async (id: string) => {
		if (!shell) return;
		await shell.invoke('mcp:stopServer', id);
		await onRefreshMcpStatuses();
	}, [shell, onRefreshMcpStatuses]);

	const onRestartMcpServer = useCallback(async (id: string) => {
		if (!shell) return;
		await shell.invoke('mcp:restartServer', id);
		await onRefreshMcpStatuses();
	}, [shell, onRefreshMcpStatuses]);

	// ── 洋葱圈：IDE 专属 MCP 回调 ──

	// info 刷新 IDE 专属 server 运行时状态（走 /ide/mcp/rpc，仅 ide. 前缀）
	const onRefreshIdeMcpStatuses = useCallback(async () => {
		if (!shell) return;
		const ids = ideMcpServers.map((s) => s.id);
		if (ids.length === 0) {
			setIdeMcpStatuses([]);
			return;
		}
		const r = (await shell.invoke('mcp:ideStatuses', ids)) as { statuses?: McpServerStatus[] } | undefined;
		setIdeMcpStatuses(r?.statuses ?? []);
	}, [shell, ideMcpServers]);

	// info 连接 IDE 专属 server（携带配置：宿主内存 ephemeral 配置重启即失，需渲染侧随连随传）
	const onStartIdeMcpServer = useCallback(async (id: string, config?: McpServerConfig) => {
		if (!shell) return;
		await shell.invoke('mcp:ideConnect', id, config ?? {});
		await onRefreshIdeMcpStatuses();
	}, [shell, onRefreshIdeMcpStatuses]);

	// info 断开 IDE 专属 server
	const onStopIdeMcpServer = useCallback(async (id: string) => {
		if (!shell) return;
		await shell.invoke('mcp:ideDisconnect', id);
		await onRefreshIdeMcpStatuses();
	}, [shell, onRefreshIdeMcpStatuses]);

	// info 保存 IDE 专属 server：状态更新 + mcp 域即时落盘；启用中自动连接（保存即信任）
	const onSaveIdeMcpServer = useCallback((config: McpServerConfig) => {
		// info 显式保存已触发连接时跳过启动自动连接，避免重复重连
		ideAutoConnectDoneRef.current = true;
		setIdeMcpServers((prev) => {
			const exists = prev.some((s) => s.id === config.id);
			return exists ? prev.map((s) => (s.id === config.id ? config : s)) : [...prev, config];
		});
		persistDomainDebounced('mcp', {
			mcp: { ideServers: ideMcpServers, overrides: mcpOverrides },
		});
		if (config.enabled && shell) {
			void shell.invoke('mcp:ideConnect', config.id, config);
		}
	}, [shell, persistDomainDebounced, ideMcpServers, mcpOverrides]);

	// info 以最新列表持久化 IDE 专属 MCP 域（面板乐观更新/JSON 编辑后调用）
	const onChangeIdeMcpServers = useCallback((next: McpServerConfig[]) => {
		setIdeMcpServers(next);
		persistDomainDebounced('mcp', {
			mcp: { ideServers: next, overrides: mcpOverrides },
		});
	}, [persistDomainDebounced, mcpOverrides]);

	// info 删除 IDE 专属 server：移除运行时 + 状态 + mcp 域即时落盘
	const onDeleteIdeMcpServer = useCallback((id: string) => {
		setIdeMcpServers((prev) => prev.filter((s) => s.id !== id));
		setIdeMcpStatuses((prev) => prev.filter((s) => s.id !== id));
		if (shell) {
			void shell.invoke('mcp:ideRemove', id);
		}
		persistDomainDebounced('mcp', {
			mcp: { ideServers: ideMcpServers.filter((s) => s.id !== id), overrides: mcpOverrides },
		});
	}, [shell, persistDomainDebounced, ideMcpServers, mcpOverrides]);

	// info 切换继承 server 的 IDE 级启停（覆盖层持久化，不触碰宿主运行时）
	const onToggleInheritedMcp = useCallback((id: string, enabled: boolean) => {
		const next = { ...mcpOverrides, [id]: enabled };
		setMcpOverrides(next);
		persistDomainDebounced('mcp', {
			mcp: { ideServers: ideMcpServers, overrides: next },
		});
	}, [persistDomainDebounced, mcpOverrides, ideMcpServers]);

	// info MCP 启动窗口变更：mcp 域即时落盘；恢复默认传 -1（宿主归一化时删除该键，undefined 会在 IPC 序列化中被丢弃导致旧值残留）
	const onChangeMcpStartupTimeoutMs = useCallback(
		(value: number | undefined) => {
			setMcpStartupTimeoutMs(value);
			persistDomainDebounced('mcp', {
				mcp: {
					ideServers: ideMcpServers,
					overrides: mcpOverrides,
					startupTimeoutMs: value === undefined ? -1 : value,
				},
			});
		},
		[persistDomainDebounced, ideMcpServers, mcpOverrides],
	);

	const refreshWorkspaceDiskSkills = useCallback(() => {
		setDiskSkillsRefreshTicker((ticker) => ticker + 1);
	}, []);

	// info 刷新继承 Skills（洋葱圈内圈只读引用，来自宿主平台全局启用列表）
	const refreshGlobalSkills = useCallback(() => {
		setGlobalSkillsRefreshTicker((ticker) => ticker + 1);
	}, []);

	const refreshPluginRuntime = useCallback(() => {
		setPluginRuntimeRefreshTicker((ticker) => ticker + 1);
	}, []);

	const applyLoadedSettings = useCallback((st: LoadedSettingsSnapshot | undefined) => {
		const rawProviders = Array.isArray(st?.models?.providers) ? st.models.providers : [];
		setModelProviders(rawProviders);

		const rawEntries = Array.isArray(st?.models?.entries) ? st.models.entries : [];
		setModelEntries(rawEntries);
		// info 载入不等于用户编辑：预置签名跳过回写，避免宿主剥离视图把磁盘平台条目抹掉
		modelEntriesPersistSigRef.current = JSON.stringify(rawEntries);

		const saneEnabled = mergeEnabledIdsWithAllModels(rawEntries, st?.models?.enabledIds);
		setEnabledModelIds(saneEnabled);
		// info 同上：enabledIds 载入不触发回写
		enabledIdsPersistSigRef.current = JSON.stringify(saneEnabled);
		setDefaultModel(coerceDefaultModel(st?.defaultModel, rawEntries, saneEnabled));
		setThinkingByModelId(coerceThinkingByModelId(st?.models?.thinkingByModelId));
		setSpeedByModelId(coerceSpeedByModelId(st?.models?.speedByModelId));
		setMaxContextByModelId(coerceOnOffByModelId(st?.models?.maxContextByModelId));
		setMultimodalByModelId(coerceOnOffByModelId(st?.models?.multimodalByModelId));
		const rawProviderIdentity = st?.providerIdentity;
		if (rawProviderIdentity == null) {
			setProviderIdentity(defaultProviderIdentitySettings());
		} else {
			setProviderIdentity({
				...rawProviderIdentity,
				preset: resolveProviderIdentitySettings(rawProviderIdentity).preset,
			});
		}

		// info 平台提供商身份覆盖层加载（宽松形状过滤：仅保留对象值）
		const rawOverrides = st?.models?.providerIdentityOverrides;
		if (rawOverrides && typeof rawOverrides === 'object' && !Array.isArray(rawOverrides)) {
			const saneOverrides: Record<string, ProviderIdentitySettings> = {};
			for (const [key, value] of Object.entries(rawOverrides)) {
				if (key && value && typeof value === 'object' && !Array.isArray(value)) {
					saneOverrides[key] = value as ProviderIdentitySettings;
				}
			}
			setProviderIdentityOverrides(saneOverrides);
		} else {
			setProviderIdentityOverrides({});
		}

		// info 平台提供商代理覆盖层加载（宽松形状过滤：仅保留对象值）
		const rawProxyOverrides = st?.models?.providerProxyOverrides;
		if (rawProxyOverrides && typeof rawProxyOverrides === 'object' && !Array.isArray(rawProxyOverrides)) {
			const saneProxyOverrides: Record<string, ProviderProxyOverride> = {};
			for (const [key, value] of Object.entries(rawProxyOverrides)) {
				if (key && value && typeof value === 'object' && !Array.isArray(value)) {
					saneProxyOverrides[key] = value as ProviderProxyOverride;
				}
			}
			setProviderProxyOverrides(saneProxyOverrides);
		} else {
			setProviderProxyOverrides({});
		}

		// info 全局代理设置回填（缺失或非法时回落默认：关闭代理）
		setGlobalProxy(sanitizeGlobalProxySettings(st?.proxySettings));
		// info 本地下载代理设置回填（缺失或非法时回落默认：关闭代理）
		setDownloadProxy(sanitizeDownloadProxySettings(st?.downloadProxySettings));
		// info provider 级策略回填（非法形状回落空表：未配置时零行为变化）
		setProviderPolicies(normalizeProviderPoliciesSettings(st?.providerPolicies));

		const defs = defaultAgentCustomization();
		const ag = st?.agent;
		setAgentCustomization(sanitizeAgentNumericFields({
			...defs,
			...(ag ?? {}),
			importThirdPartyConfigs: true,
			rules: Array.isArray(ag?.rules) ? ag.rules : [],
			skills: Array.isArray(ag?.skills) ? ag.skills : [],
			subagents: Array.isArray(ag?.subagents) ? ag.subagents : [],
			commands: Array.isArray(ag?.commands) ? ag.commands : [],
			shellPermissionMode: ag?.shellPermissionMode ?? defs.shellPermissionMode,
			confirmShellCommands: ag?.confirmShellCommands ?? defs.confirmShellCommands,
			skipSafeShellCommandsConfirm: ag?.skipSafeShellCommandsConfirm ?? defs.skipSafeShellCommandsConfirm,
			confirmWritesBeforeExecute: ag?.confirmWritesBeforeExecute ?? defs.confirmWritesBeforeExecute,
			referencesEditable: ag?.referencesEditable ?? defs.referencesEditable,
			maxConsecutiveMistakes: ag?.maxConsecutiveMistakes ?? defs.maxConsecutiveMistakes,
			mistakeLimitEnabled: ag?.mistakeLimitEnabled ?? defs.mistakeLimitEnabled,
			backgroundForkAgent: ag?.backgroundForkAgent ?? defs.backgroundForkAgent,
			ptyChannelEnabled: ag?.ptyChannelEnabled ?? defs.ptyChannelEnabled,
			backgroundCommandEnabled: ag?.backgroundCommandEnabled ?? defs.backgroundCommandEnabled,
			serviceChannelEnabled: ag?.serviceChannelEnabled ?? defs.serviceChannelEnabled,
			serviceRegistryLimit: ag?.serviceRegistryLimit ?? defs.serviceRegistryLimit,
			toolPermissionRules: Array.isArray(ag?.toolPermissionRules)
				? dedupeToolPermissionRules(ag.toolPermissionRules)
				: [],
			shouldAvoidPermissionPrompts: ag?.shouldAvoidPermissionPrompts ?? defs.shouldAvoidPermissionPrompts,
			hooksEnabled: ag?.hooksEnabled ?? defs.hooksEnabled,
			hideSecrets: ag?.hideSecrets ?? defs.hideSecrets,
			backgroundTaskRevive: ag?.backgroundTaskRevive ?? defs.backgroundTaskRevive,
			subagentPerCallModel: ag?.subagentPerCallModel ?? defs.subagentPerCallModel,
			subagentExcludeAgentsMd: ag?.subagentExcludeAgentsMd ?? defs.subagentExcludeAgentsMd,
			unexpectedStopDetection:
				ag?.unexpectedStopDetection === 'none' || ag?.unexpectedStopDetection === 'smart'
					? ag.unexpectedStopDetection
					: defs.unexpectedStopDetection,
			memoryExtraction: ag?.memoryExtraction !== undefined ? { ...ag.memoryExtraction } : undefined,
			// info 四期第八轮扩展域回填（宽松归一：非法形状回落缺省）
			costGate: sanitizeCostGate(ag?.costGate),
			blob: sanitizeBlob(ag?.blob),
			blobBroker: sanitizeBlobBroker(ag?.blobBroker),
			stableKnowledge: ag?.stableKnowledge === true,
			restrictedFolders: Array.isArray(ag?.restrictedFolders)
				? ag.restrictedFolders.filter((p): p is string => typeof p === 'string' && p.trim() !== '')
				: [],
			// info 按模型压缩阈值回填（宽松归一：非法形状/条目剔除，数字字段钳制）
			compactionModelThresholds: sanitizeCompactionModelThresholds(ag?.compactionModelThresholds),
			// info 运行时设置域回填（宽松归一：非法值回落缺省，未配置保持关闭）
			responsesWebSocket: normalizeResponsesWebSocketSettings(ag?.responsesWebSocket),
			anthropicMessageThreads: normalizeAnthropicMessageThreadsSettings(ag?.anthropicMessageThreads),
			subagentWorker: normalizeSubagentWorkerSettings(ag?.subagentWorker),
			prewalkImplementation: normalizePrewalkImplementationSettings(ag?.prewalkImplementation),
			accountPools: normalizeAccountPoolsSettings(ag?.accountPools),
		}));

		// info 加载即执行一次性迁移：closeEmptyGroups 死开关时代持久化的 false 纠正为默认 true（修订号标记后用户手改受尊重）
		setEditorSettings(migrateEditorSettingsOnLoad(st?.editor));
		setTeamSettings(normalizeTeamSettings(st?.team));
		// info 角色模型回填走白名单归一（含 vision/translate，防重启后角色配置丢失）
		setRoleModelSettings(normalizeRoleModelSettings(st?.roleModels));
		setBotIntegrations(Array.isArray(st?.bots?.integrations) ? st!.bots!.integrations : []);
		// info 能力设置回填（缺失或非法时回落默认：内置引擎 + 电脑操作关闭）
		setCapabilitySettingsState(normalizeCapabilitySettings(st?.capabilities));
		// info 偏好设置回填（默认启动窗口；缺失或非法时回落 system=跟随上次关闭）
		setStartupWindowPreference(normalizeStartupWindowPreference(st?.preferences?.startupWindow));
		// info 会话自动滚动开关回填（缺失或非法时回落默认开启；服务端缺失时保留本地缓存值防丢偏好）
		setChatAutoScrollEnabled(
			st?.preferences?.chatAutoScroll === undefined
				? readChatAutoScrollEnabled()
				: normalizeChatAutoScrollEnabled(st.preferences.chatAutoScroll),
		);
		// info 洋葱圈：读取 IDE 专属 MCP 域（ideServers + overrides；旧版 mcp.servers 数据不读取，避免误读为 IDE 专属）
		setIdeMcpServers(Array.isArray(st?.mcp?.ideServers) ? st.mcp.ideServers : []);
		setMcpOverrides(st?.mcp?.overrides && typeof st.mcp.overrides === 'object' ? st.mcp.overrides : {});
		// info MCP 启动窗口回填（非法/缺失回落 undefined=后端默认 250ms）
		const rawStartupTimeout = (st?.mcp as Record<string, unknown> | undefined)?.startupTimeoutMs;
		setMcpStartupTimeoutMs(
			typeof rawStartupTimeout === 'number' && Number.isFinite(rawStartupTimeout) && rawStartupTimeout >= 0
				? rawStartupTimeout
				: undefined,
		);
	}, []);

	useEffect(() => {
		if (import.meta.env.DEV) {
			console.warn(
				'[VoidShell] 调试：在应用窗口按 Ctrl+Shift+I（macOS：⌥⌘I）打开开发者工具；输入 window.__voidShellTabCloseLog 查看最近记录。'
			);
		}
	}, []);

	useEffect(() => {
		// info 主进程按全局工作区存储返回项目切片（无工作区返回空切片），渲染层仅以 shell 判定
		if (!shell) {
			setProjectAgentSlice(EMPTY_PROJECT_AGENT);
			return;
		}
		// info 工作区切换即清陈旧切片：防旧项目 rules/skills/subagents 在新项目短暂可见
		setProjectAgentSlice(EMPTY_PROJECT_AGENT);
		let cancelled = false;
		const cancelIdle = scheduleIdleWorkspaceLoad(() => {
			void (async () => {
				const r = (await shell.invoke('workspaceAgent:get')) as {
					ok?: boolean;
					slice?: { rules?: AgentRule[]; skills?: AgentSkill[]; subagents?: AgentSubagent[] };
				};
				if (cancelled) return;
				const slice = r?.slice;
				startTransition(() => {
					setProjectAgentSlice({
						rules: tagProjectOrigin(slice?.rules),
						skills: tagProjectOrigin(slice?.skills),
						subagents: tagProjectOrigin(slice?.subagents),
					});
				});
			})();
		});
		return () => {
			cancelled = true;
			cancelIdle();
		};
	}, [shell, workspace]);

	useEffect(() => {
		// info 主进程按全局工作区存储返回磁盘技能（无工作区返回空数组），渲染层仅以 shell 判定
		if (!shell) {
			setWorkspaceDiskSkills([]);
			prevDiskSkillsWorkspaceRef.current = workspace;
			return;
		}
		// info 工作区切换即清陈旧磁盘技能（ticker 刷新不清理，避免设置页闪空）
		if (prevDiskSkillsWorkspaceRef.current !== workspace) {
			setWorkspaceDiskSkills([]);
		}
		prevDiskSkillsWorkspaceRef.current = workspace;
		let cancelled = false;
		const cancelIdle = scheduleIdleWorkspaceLoad(() => {
			void (async () => {
				try {
					const r = (await shell.invoke('workspace:listDiskSkills')) as { ok?: boolean; skills?: AgentSkill[] };
					if (cancelled) return;
					startTransition(() => {
						setWorkspaceDiskSkills(Array.isArray(r?.skills) ? r.skills : []);
					});
				} catch {
					if (!cancelled) {
						setWorkspaceDiskSkills([]);
					}
				}
			})();
		});
		return () => {
			cancelled = true;
			cancelIdle();
		};
	}, [shell, workspace, diskSkillsRefreshTicker]);

	// info 提示词模板（.yuna/prompts/*.md 项目级+用户级；slash 菜单「提示词模板」数据源）
	const [promptTemplates, setPromptTemplates] = useState<PromptTemplateMenuItem[]>([]);

	useEffect(() => {
		if (!shell) {
			setPromptTemplates([]);
			setDiskCommands([]);
			return;
		}
		let cancelled = false;
		const cancelIdle = scheduleIdleWorkspaceLoad(() => {
			void (async () => {
				try {
					const r = (await shell.invoke('workspace:listPromptTemplates')) as {
						ok?: boolean;
						templates?: PromptTemplateMenuItem[];
						diskCommands?: Array<Omit<AgentCommand, 'id'>>;
					};
					if (cancelled) return;
					startTransition(() => {
						setPromptTemplates(Array.isArray(r?.templates) ? r.templates : []);
						// info 磁盘命令映射 AgentCommand（id 以 disk-cmd- 前缀合成；origin=user 供菜单 source 展示）
						const cmds = (Array.isArray(r?.diskCommands) ? r.diskCommands : []).map(
							(c, i) => ({ ...c, id: `disk-cmd-${c.slash}-${i}`, origin: 'user' }) as AgentCommand,
						);
						setDiskCommands(cmds);
					});
				} catch {
					if (!cancelled) {
						setPromptTemplates([]);
						setDiskCommands([]);
					}
				}
			})();
		});
		return () => {
			cancelled = true;
			cancelIdle();
		};
	}, [shell, workspace]);

	useEffect(() => {
		if (!shell) {
			setPluginRuntimeState(EMPTY_PLUGIN_RUNTIME_STATE);
			return;
		}
		// info 项目级插件贡献（skills/commands/models/MCP）按窗口工作区解析：
		//      切项目先清空旧项目贡献（模型选择器立即回落），空闲期再拉新项目运行态，
		//      防止上个项目的插件模型列表跨项目残留
		setPluginRuntimeState(EMPTY_PLUGIN_RUNTIME_STATE);
		let cancelled = false;
		const cancelIdle = scheduleIdleWorkspaceLoad(() => {
			void (async () => {
				try {
					const next = (await shell.invoke('plugins:getRuntimeState')) as PluginRuntimeState;
					if (cancelled) {
						return;
					}
					startTransition(() => {
						setPluginRuntimeState(coercePluginRuntimeState(next));
					});
				} catch {
					if (!cancelled) {
						setPluginRuntimeState(EMPTY_PLUGIN_RUNTIME_STATE);
					}
				}
			})();
		});
		return () => {
			cancelled = true;
			cancelIdle();
		};
	}, [shell, workspace, pluginRuntimeRefreshTicker]);

	useEffect(() => {
		if (!shell?.subscribePluginsChanged) {
			return;
		}
		return shell.subscribePluginsChanged(() => {
			refreshPluginRuntime();
		});
	}, [shell, refreshPluginRuntime]);

	useEffect(() => {
		// info 模型选择器打开时请求刷新插件运行态：llm 目录变化不经过插件启停事件
		const listener = () => refreshPluginRuntime();
		window.addEventListener(PLUGIN_RUNTIME_REFRESH_EVENT, listener);
		return () => {
			window.removeEventListener(PLUGIN_RUNTIME_REFRESH_EVENT, listener);
		};
	}, [refreshPluginRuntime]);

	useEffect(() => {
		// info 空闲期拉取宿主平台全局启用的 Skills（洋葱圈内圈只读引用，失败静默保持空态）
		if (!shell) {
			setGlobalSkills([]);
			return;
		}
		let cancelled = false;
		const cancelIdle = scheduleIdleWorkspaceLoad(() => {
			void (async () => {
				try {
					const r = (await shell.invoke('skills:getGlobal')) as { ok?: boolean; skills?: AgentSkill[] };
					if (cancelled) return;
					startTransition(() => {
						setGlobalSkills(Array.isArray(r?.skills) ? r.skills : []);
					});
				} catch {
					if (!cancelled) {
						setGlobalSkills([]);
					}
				}
			})();
		});
		return () => {
			cancelled = true;
			cancelIdle();
		};
	}, [shell, globalSkillsRefreshTicker]);

	// info IDE 专属 server 启动自动连接（enabled+autoStart 才连，携带配置以重建宿主内存注册）
	useEffect(() => {
		if (!shell || ideAutoConnectDoneRef.current || ideMcpServers.length === 0) {
			return;
		}
		ideAutoConnectDoneRef.current = true;
		for (const server of ideMcpServers) {
			if (server.enabled !== false && server.autoStart !== false) {
				void shell.invoke('mcp:ideConnect', server.id, server);
			}
		}
	}, [shell, ideMcpServers]);

	return {
		// Model
		modelProviders, setModelProviders,
		defaultModel, setDefaultModel,
		modelEntries, setModelEntries,
		enabledModelIds, setEnabledModelIds,
		thinkingByModelId, setThinkingByModelId,
		speedByModelId, setSpeedByModelId,
		maxContextByModelId, setMaxContextByModelId,
		multimodalByModelId, setMultimodalByModelId,
		providerIdentity, setProviderIdentity,
		providerIdentityOverrides, setProviderIdentityOverrides,
		providerProxyOverrides, setProviderProxyOverrides,
		globalProxy,
		downloadProxy,
		providerPolicies,
		hasSelectedModel,
		modelPickerItems,
		modelPillLabel,
		isModelVisionEnabled,
		// Agent
		agentCustomization, setAgentCustomization,
		projectAgentSlice, setProjectAgentSlice,
		workspaceDiskSkills, setWorkspaceDiskSkills,
		diskSkillsRefreshTicker, setDiskSkillsRefreshTicker,
		refreshWorkspaceDiskSkills,
		promptTemplates,
		pluginRuntimeState,
		refreshPluginRuntime,
		mergedAgentCustomization,
		onChangeMergedAgentCustomization,
		// Editor / MCP
		editorSettings, setEditorSettings,
		mcpServers, setMcpServers,
		mcpStatuses, setMcpStatuses,
		ideMcpServers, setIdeMcpServers,
		ideMcpStatuses, setIdeMcpStatuses,
		mcpOverrides, setMcpOverrides,
		mcpStartupTimeoutMs, onChangeMcpStartupTimeoutMs,
		globalSkills, setGlobalSkills,
		refreshGlobalSkills,
		teamSettings, setTeamSettings,
		roleModelSettings, setRoleModelSettings,
		botIntegrations, setBotIntegrations,
		// 工具能力（浏览器引擎 + 电脑操作开关）
		capabilitySettings, setCapabilitySettings,
		// 偏好设置（默认启动窗口）
		startupWindowPreference, onChangeStartupWindowPreference,
		// 偏好设置（会话自动滚动开关）
		chatAutoScrollEnabled, onChangeChatAutoScrollEnabled,
		// Settings page
		settingsPageOpen, setSettingsPageOpen,
		settingsInitialNav,
		settingsOpenPending,
		openSettingsPage,
		// Callbacks
		onPickDefaultModel,
		onChangeModelEntries,
		onChangeModelProviders,
		onChangeProviderIdentity,
		onChangeProviderIdentityOverride,
		onChangeProviderProxyOverride,
		onChangeGlobalProxy,
		onChangeDownloadProxy,
		onChangeProviderPolicies,
		onChangeEditorSettings,
		onChangeTeamSettings,
		onChangeRoleModelSettings,
		onRefreshMcpStatuses,
		onRefreshMcpServers,
		onStartMcpServer,
		onStopMcpServer,
		onRestartMcpServer,
		onRefreshIdeMcpStatuses,
		onStartIdeMcpServer,
		onStopIdeMcpServer,
		onSaveIdeMcpServer,
		onDeleteIdeMcpServer,
		onToggleInheritedMcp,
		onChangeIdeMcpServers,
		applyLoadedSettings,
	};
}
