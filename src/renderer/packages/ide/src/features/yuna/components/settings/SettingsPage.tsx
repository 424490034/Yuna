import { readLocal, writeLocal } from '../../utils/localStore';
import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import type { SettingsNavId, SettingsNavTabId, SettingsPageProps } from '../../types/settingsNav';
import { ALL_SETTINGS_NAV_IDS, hasSettingsNavOwnTitle, resolveSettingsNavRequest } from '../../types/settingsNav';
import type { EcosystemTabId } from './ecosystem/EcosystemPanel';
import { useI18n } from '../../i18n';
import { SettingsPanelSkeleton } from './SettingsPanelSkeleton';
import { useSettingsOverlayEscape } from './settingsOverlayStack';

// info 兼容导出：历史调用方从本文件导入 SettingsNavId / ALL_SETTINGS_NAV_IDS / SettingsPageProps
export type { SettingsNavId, SettingsNavRequest, SettingsPageProps } from '../../types/settingsNav';
export { ALL_SETTINGS_NAV_IDS } from '../../types/settingsNav';

const KnowledgeSettingsPanel = lazy(() =>
	import('./knowledge/KnowledgeSettingsPanel').then((m) => ({ default: m.KnowledgeSettingsPanel })),
);
const EcosystemPanel = lazy(() => import('./ecosystem/EcosystemPanel').then((m) => ({ default: m.EcosystemPanel })));
const EcosystemSkillsTab = lazy(() =>
	import('./ecosystem/EcosystemSkillsTab').then((m) => ({ default: m.EcosystemSkillsTab })),
);
const SettingsMcpPanel = lazy(() => import('./SettingsMcpPanel').then((m) => ({ default: m.SettingsMcpPanel })));
const SettingsPluginsPanel = lazy(() => import('./SettingsPluginsPanel').then((m) => ({ default: m.SettingsPluginsPanel })));
const MarketPanel = lazy(() => import('./market/MarketPanel').then((m) => ({ default: m.MarketPanel })));
const SettingsAgentPanel = lazy(() =>
	import('./SettingsAgentPanel').then((m) => ({ default: m.SettingsAgentPanel })),
);
const SettingsDiagnosticsPanel = lazy(() =>
	import('./SettingsDiagnosticsPanel').then((m) => ({ default: m.SettingsDiagnosticsPanel })),
);
const SchedulerSettingsPanel = lazy(() =>
	import('./scheduler/SchedulerSettingsPanel').then((m) => ({ default: m.SchedulerSettingsPanel })),
);
const LocalModelsPanel = lazy(() =>
	import('./tools/LocalModelsPanel').then((m) => ({ default: m.LocalModelsPanel })),
);
const SettingsSessionTransferPanel = lazy(() =>
	import('./sessionTransfer/SettingsSessionTransferPanel').then((m) => ({
		default: m.SettingsSessionTransferPanel,
	})),
);
const SettingsPhase7Panel = lazy(() =>
	import('./SettingsPhase7Panel').then((m) => ({ default: m.SettingsPhase7Panel })),
);
const GeneralSettingsPanel = lazy(() =>
	import('./general/GeneralSettingsPanel').then((m) => ({ default: m.GeneralSettingsPanel })),
);
const SettingsExternalCallsPanel = lazy(() =>
	import('./external/SettingsExternalCallsPanel').then((m) => ({ default: m.SettingsExternalCallsPanel })),
);
const ModelsSettingsPanel = lazy(() =>
	import('./models/ModelsSettingsPanel').then((m) => ({ default: m.ModelsSettingsPanel })),
);
const AgentsSettingsPanel = lazy(() =>
	import('./agents/AgentsSettingsPanel').then((m) => ({ default: m.AgentsSettingsPanel })),
);
const SearchSettingsPanel = lazy(() =>
	import('./search/SearchSettingsPanel').then((m) => ({ default: m.SearchSettingsPanel })),
);
const ToolsSettingsPanel = lazy(() =>
	import('./tools/ToolsSettingsPanel').then((m) => ({ default: m.ToolsSettingsPanel })),
);
const PetSettingsPanel = lazy(() =>
	import('./pet/PetSettingsPanel').then((m) => ({ default: m.PetSettingsPanel })),
);
const PersonaSettingsPanel = lazy(() =>
	import('./persona/PersonaSettingsPanel').then((m) => ({ default: m.PersonaSettingsPanel })),
);

// info 各导航面板按 props 浅比较隔离：无关设置域（MCP 状态、外观等）变化不重渲染当前面板
const MemoGeneralSettingsPanel = memo(GeneralSettingsPanel);
const MemoExternalCallsPanel = memo(SettingsExternalCallsPanel);
const MemoModelsSettingsPanel = memo(ModelsSettingsPanel);
const MemoAgentsSettingsPanel = memo(AgentsSettingsPanel);
const MemoSearchSettingsPanel = memo(SearchSettingsPanel);
const MemoToolsSettingsPanel = memo(ToolsSettingsPanel);
const MemoPetSettingsPanel = memo(PetSettingsPanel);
const MemoPersonaSettingsPanel = memo(PersonaSettingsPanel);
const MemoKnowledgeSettingsPanel = memo(KnowledgeSettingsPanel);
const MemoSchedulerSettingsPanel = memo(SchedulerSettingsPanel);
const MemoLocalModelsPanel = memo(LocalModelsPanel);
const MemoDiagnosticsPanel = memo(SettingsDiagnosticsPanel);
const MemoSessionTransferPanel = memo(SettingsSessionTransferPanel);
const MemoPhase7Panel = memo(SettingsPhase7Panel);
const MemoMarketPanel = memo(MarketPanel);
const MemoEcosystemPanel = memo(EcosystemPanel);

/** 将旧导航解析出的 tab 映射为生态页 tab（旧能力源深链落到来源视图） */
function toEcosystemTab(tab: SettingsNavTabId | undefined): EcosystemTabId | null {
	return tab === 'sources' ? tab : null;
}

type NavItem = { id: SettingsNavId; label: string };

/** 各导航的标题 i18n key */
const NAV_TITLE_KEY: Record<SettingsNavId, string> = {
	general: 'settings.title.general',
	knowledge: 'settings.title.knowledge',
	models: 'settings.title.models',
	agents: 'settings.title.agents',
	scheduler: 'settings.title.scheduler',
	search: 'settings.title.search',
	marketplace: 'settings.title.marketplace',
	ecosystem: 'settings.title.ecosystem',
	externalCalls: 'settings.title.externalCalls',
	tools: 'settings.title.tools',
	localModels: 'settings.title.localModels',
	pet: 'settings.title.pet',
	persona: 'settings.title.persona',
	diagnostics: 'settings.title.diagnostics',
	sessionTransfer: 'settings.title.sessionTransfer',
	phase7: 'settings.title.phase7',
};

/** 生成侧栏导航项（按白名单顺序） */
function navItemsForT(t: (key: string) => string): NavItem[] {
	return ALL_SETTINGS_NAV_IDS.map((id) => ({ id, label: t(`settings.nav.${id}`) }));
}

const SETTINGS_SIDEBAR_KEY = 'yuna:settings-sidebar-w-v1';
const SETTINGS_SIDEBAR_DEFAULT = 260;
const SETTINGS_SIDEBAR_MIN = 200;
const SETTINGS_SIDEBAR_MAX = 480;

/** 读取持久化的侧栏宽度（越界/缺失回落默认值） */
function readSettingsSidebarWidth(): number {
	try {
		if (typeof window === 'undefined') {
			return SETTINGS_SIDEBAR_DEFAULT;
		}
		const raw = readLocal(SETTINGS_SIDEBAR_KEY);
		if (raw) {
			const n = Number.parseInt(raw, 10);
			if (!Number.isNaN(n)) {
				return clampSettingsSidebarWidth(n);
			}
		}
	} catch {
		/* ignore */
	}
	return SETTINGS_SIDEBAR_DEFAULT;
}

/** 将侧栏宽度 clamp 到允许区间（并受视口约束） */
function clampSettingsSidebarWidth(w: number): number {
	const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
	const maxByViewport = Math.max(SETTINGS_SIDEBAR_MIN + 20, vw - 360);
	const cap = Math.min(SETTINGS_SIDEBAR_MAX, maxByViewport);
	return Math.min(Math.max(w, SETTINGS_SIDEBAR_MIN), cap);
}

/** 通用导航图标（滑杆） */
function IconSlidersNav({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
			<circle cx="9" cy="6" r="2" fill="var(--void-bg-0)" />
			<circle cx="15" cy="12" r="2" fill="var(--void-bg-0)" />
			<circle cx="11" cy="18" r="2" fill="var(--void-bg-0)" />
		</svg>
	);
}

/** 执行与安全图标（盾牌） */
function IconShieldNav({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M12 3 5 6v5c0 4.5 2.7 8.6 7 10 4.3-1.4 7-5.5 7-10V6l-7-3Z" strokeLinecap="round" strokeLinejoin="round" />
			<path d="m9.5 12 2 2 3.5-4" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 自主任务图标（时钟） */
function IconClockNav({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="12" cy="12" r="8.5" />
			<path d="M12 7.5V12l3 2" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 模型图标（芯片） */
function IconChip({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<rect x="4" y="8" width="16" height="8" rx="2" />
			<path d="M9 12h.01M15 12h.01" strokeLinecap="round" />
		</svg>
	);
}

/** 知识库图标（书本） */
function IconBookNav({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5V5.5Z" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 编码 CLI 图标（终端） */
function IconTerminalNav({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<rect x="3" y="4" width="18" height="16" rx="2" />
			<path d="m7 9 3 3-3 3M13 15h4" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 搜索导航图标（放大镜 + 结果横线） */
function IconSearchNav({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="10.5" cy="10.5" r="6.5" />
			<path d="M15.5 15.5 21 21" strokeLinecap="round" />
			<path d="M7.75 9.5h5.5M7.75 12h3.5" strokeLinecap="round" />
		</svg>
	);
}

/** 生态图标（拼图） */
function IconPuzzle({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M10 5a2 2 0 1 1 4 0v1h3a1 1 0 0 1 1 1v3h-1a2 2 0 1 0 0 4h1v3a1 1 0 0 1-1 1h-3v-1a2 2 0 1 0-4 0v1H7a1 1 0 0 1-1-1v-3h1a2 2 0 1 0 0-4H6V7a1 1 0 0 1 1-1h3V5Z" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 市场图标（购物袋线稿） */
function IconMarketNav({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M6 8h12l1.2 12.2a1 1 0 0 1-1 1.1H5.8a1 1 0 0 1-1-1.1L6 8Z" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M9 10V6a3 3 0 0 1 6 0v4" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 桌宠导航图标（爪印） */
function IconPawNav({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="7" cy="8" r="2.2" />
			<circle cx="12" cy="6" r="2.2" />
			<circle cx="17" cy="8" r="2.2" />
			<path d="M12 12c2.8 0 5 2.2 5 4.6 0 1.9-1.5 3.4-3.4 3.4h-3.2C8.5 20 7 18.5 7 16.6 7 14.2 9.2 12 12 12Z" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 本地模型图标（分层模型） */
function IconLocalModelsNav({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="m12 3 8 4-8 4-8-4 8-4Z" strokeLinecap="round" strokeLinejoin="round" />
			<path d="m4 12 8 4 8-4M4 17l8 4 8-4" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 人设导航图标（人物轮廓） */
function IconPersonaNav({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="12" cy="8" r="3.4" />
			<path d="M5 20c0-3.4 3.1-6 7-6s7 2.6 7 6" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 会话传输图标（双向箭头） */
function IconSessionTransferNav({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M4 8h13M14 5l3 3-3 3" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M20 16H7M10 13l-3 3 3 3" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 七期能力图标（分层能力栈） */
function IconPhase7Nav({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="m12 3 8 4-8 4-8-4 8-4Z" strokeLinecap="round" strokeLinejoin="round" />
			<path d="m4 12 8 4 8-4M4 17l8 4 8-4" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 返回图标 */
function IconBack({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M19 12H5M12 19l-7-7 7-7" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 按导航 id 返回侧栏图标 */
function IconExternalCallNav({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M14 4h6v6" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M20 4l-8.5 8.5" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M19 14v4.5A1.5 1.5 0 0 1 17.5 20h-11A1.5 1.5 0 0 1 5 18.5v-11A1.5 1.5 0 0 1 6.5 6H11" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function navIcon(id: SettingsNavId) {
	switch (id) {
		case 'general':
			return <IconSlidersNav />;
		case 'knowledge':
			return <IconBookNav />;
		case 'models':
			return <IconChip />;
		case 'agents':
			return <IconShieldNav />;
		case 'scheduler':
			return <IconClockNav />;
		case 'search':
			return <IconSearchNav />;
		case 'marketplace':
			return <IconMarketNav />;
		case 'ecosystem':
			return <IconPuzzle />;
		case 'externalCalls':
			return <IconExternalCallNav />;
		case 'tools':
			return <IconTerminalNav />;
		case 'localModels':
			return <IconLocalModelsNav />;
		case 'pet':
			return <IconPawNav />;
		case 'persona':
			return <IconPersonaNav />;
		case 'sessionTransfer':
			return <IconSessionTransferNav />;
		case 'phase7':
			return <IconPhase7Nav />;
		default:
			return <IconSlidersNav />;
	}
}

export const SettingsPage = memo(function SettingsPage({
	onClose,
	initialNav,
	defaultModel,
	modelProviders,
	modelEntries,
	providerIdentity,
	providerIdentityOverrides,
	providerProxyOverrides,
	globalProxy,
	downloadProxy,
	providerPolicies,
	onChangeGlobalProxy,
	onChangeDownloadProxy,
	onChangeProviderPolicies,
	onChangeModelProviders,
	onChangeModelEntries,
	onChangeProviderIdentity,
	onChangeProviderIdentityOverride,
	onChangeProviderProxyOverride,
	onPickDefaultModel,
	agentCustomization,
	onChangeAgentCustomization,
	teamSettings,
	onChangeTeamSettings,
	roleModelSettings,
	onChangeRoleModelSettings,
	capabilitySettings,
	onChangeCapabilitySettings,
	startupWindowPreference,
	onChangeStartupWindowPreference,
	botIntegrations,
	onChangeBotIntegrations,
	onOpenSkillCreator,
	onOpenWorkspaceSkillFile,
	onDeleteWorkspaceSkillDisk,
	onRefreshDiskSkills,
	onRefreshGlobalSkills,
	editorSettings,
	onChangeEditorSettings,
	onPersistLanguage,
	mcpServers,
	onChangeMcpServers,
	mcpStatuses,
	onRefreshMcpStatuses,
	onStartMcpServer,
	onStopMcpServer,
	onRestartMcpServer,
	inheritedMcpServers,
	inheritedMcpStatuses,
	inheritedMcpOverrides,
	onToggleInheritedMcpServer,
	onRefreshInheritedMcpStatuses,
	onRefreshInheritedMcpServers,
	shell,
	workspaceOpen,
	colorMode,
	onChangeColorMode,
	effectiveColorScheme,
	appearanceSettings,
	onChangeAppearanceSettings,
	showTransientToast,
	threadId,
	threadTitle,
	workspaceRoot,
}: SettingsPageProps) {
	const { t, locale, setLocale } = useI18n();
	const navItems = useMemo(() => navItemsForT(t), [t]);
	// info 旧导航 id 经重定向映射解析为一级导航 + 聚合面板初始 tab
	const resolvedInitial = useMemo(() => resolveSettingsNavRequest(initialNav), [initialNav]);
	const [nav, setNav] = useState<SettingsNavId>(resolvedInitial.nav);
	const [initialTab, setInitialTab] = useState(resolvedInitial.tab);
	// info 市场页「管理」跳转生态页时携带的目标 tab；旧能力源深链解析为来源视图
	const [ecosystemTab, setEcosystemTab] = useState<EcosystemTabId | null>(() =>
		toEcosystemTab(resolvedInitial.tab),
	);
	const [sidebarWidth, setSidebarWidth] = useState(() => readSettingsSidebarWidth());
	const [navPending, startNavTransition] = useTransition();

	// info useTransition 返回的 start 每次渲染都会重建，不能作为 effect 依赖：
	// info 否则 effect 每次渲染都会重放「外部导航请求」并把用户点击切回的页面覆盖回去（死循环 + 导航失效）
	const startNavTransitionRef = useRef(startNavTransition);
	startNavTransitionRef.current = startNavTransition;

	/** 侧栏拖拽起始（记录起点并挂全局移动监听） */
	const beginResizeSidebar = useCallback(
		(e: React.MouseEvent) => {
			e.preventDefault();
			const startX = e.clientX;
			const startW = sidebarWidth;
			const onMove = (ev: MouseEvent) => {
				const next = clampSettingsSidebarWidth(startW + (ev.clientX - startX));
				setSidebarWidth(next);
			};
			const onUp = () => {
				document.removeEventListener('mousemove', onMove);
				document.removeEventListener('mouseup', onUp);
				document.body.style.cursor = '';
				document.body.style.userSelect = '';
				setSidebarWidth((w) => {
					const c = clampSettingsSidebarWidth(w);
					try {
						writeLocal(SETTINGS_SIDEBAR_KEY, String(c));
					} catch {
						/* ignore */
					}
					return c;
				});
			};
			document.body.style.cursor = 'col-resize';
			document.body.style.userSelect = 'none';
			document.addEventListener('mousemove', onMove);
			document.addEventListener('mouseup', onUp);
		},
		[sidebarWidth],
	);

	/** 双击恢复侧栏默认宽度 */
	const resetSidebarWidth = useCallback(() => {
		const w = clampSettingsSidebarWidth(SETTINGS_SIDEBAR_DEFAULT);
		setSidebarWidth(w);
		try {
			writeLocal(SETTINGS_SIDEBAR_KEY, String(w));
		} catch {
			/* ignore */
		}
	}, []);

	// info 外部导航请求变更时（含旧 id 重定向）切换一级导航并重置初始 tab；
	// info 切换函数经 ref 读取，避免因 start 引用每次渲染变化而让本 effect 反复重放
	useEffect(() => {
		startNavTransitionRef.current(() => {
			setNav(resolvedInitial.nav);
			setInitialTab(resolvedInitial.tab);
			setEcosystemTab(toEcosystemTab(resolvedInitial.tab));
		});
	}, [resolvedInitial]);

	/** 市场页「管理」跳转生态页：引用稳定，避免市场面板因内联回调重渲染 */
	const handleMarketManage = useCallback((tab: EcosystemTabId) => {
		startNavTransitionRef.current(() => {
			setEcosystemTab(tab);
			setNav('ecosystem');
		});
	}, []);

	/** 生态页技能 tab 渲染器（引用稳定，隔离无关设置域变化） */
	const renderEcosystemSkills = useCallback(
		() => (
			<EcosystemSkillsTab
				value={agentCustomization}
				onChange={onChangeAgentCustomization}
				workspaceOpen={workspaceOpen}
				{...(onOpenSkillCreator ? { onOpenSkillCreator } : {})}
				{...(onOpenWorkspaceSkillFile ? { onOpenWorkspaceSkillFile } : {})}
				{...(onDeleteWorkspaceSkillDisk ? { onDeleteWorkspaceSkillDisk } : {})}
				{...(onRefreshDiskSkills ? { onRefreshDiskSkills } : {})}
				{...(onRefreshGlobalSkills ? { onRefreshGlobalSkills } : {})}
			/>
		),
		[
			agentCustomization,
			onChangeAgentCustomization,
			workspaceOpen,
			onOpenSkillCreator,
			onOpenWorkspaceSkillFile,
			onDeleteWorkspaceSkillDisk,
			onRefreshDiskSkills,
			onRefreshGlobalSkills,
		],
	);

	/** 生态页插件 tab 渲染器 */
	const renderEcosystemPlugins = useCallback(
		() => <SettingsPluginsPanel shell={shell} workspaceOpen={workspaceOpen} />,
		[shell, workspaceOpen],
	);

	/** 生态页 MCP tab 渲染器 */
	const renderEcosystemMcp = useCallback(
		() => (
			<SettingsMcpPanel
				servers={mcpServers}
				statuses={mcpStatuses}
				onChangeServers={onChangeMcpServers}
				onRefreshStatuses={onRefreshMcpStatuses}
				onStartServer={onStartMcpServer}
				onStopServer={onStopMcpServer}
				onRestartServer={onRestartMcpServer}
				inheritedServers={inheritedMcpServers}
				inheritedStatuses={inheritedMcpStatuses}
				inheritedOverrides={inheritedMcpOverrides}
				onToggleInheritedServer={onToggleInheritedMcpServer}
				onRefreshInheritedStatuses={onRefreshInheritedMcpStatuses}
				onRefreshInheritedServers={onRefreshInheritedMcpServers}
				shell={shell}
			/>
		),
		[
			mcpServers,
			mcpStatuses,
			onChangeMcpServers,
			onRefreshMcpStatuses,
			onStartMcpServer,
			onStopMcpServer,
			onRestartMcpServer,
			inheritedMcpServers,
			inheritedMcpStatuses,
			inheritedMcpOverrides,
			onToggleInheritedMcpServer,
			onRefreshInheritedMcpStatuses,
			onRefreshInheritedMcpServers,
			shell,
		],
	);

	/** 生态页规则 tab 渲染器 */
	const renderEcosystemRules = useCallback(
		() => (
			<SettingsAgentPanel
				value={agentCustomization}
				onChange={onChangeAgentCustomization}
				locale={locale}
				workspaceOpen={workspaceOpen}
			/>
		),
		[agentCustomization, onChangeAgentCustomization, locale, workspaceOpen],
	);

	/** 市场页继承技能 slug 列表（引用稳定，避免市场面板重渲染） */
	const marketInheritedSkillSlugs = useMemo(
		() =>
			(agentCustomization.skills ?? [])
				.filter((s) => s.id.startsWith('global-skill-') || s.id.startsWith('plugin-skill-'))
				.map((s) => s.slug)
				.filter((slug) => slug.length > 0),
		[agentCustomization.skills],
	);

	/** 市场页本地规则/命令列表（引用稳定） */
	const marketLocalRules = useMemo(() => agentCustomization.rules ?? [], [agentCustomization.rules]);
	const marketLocalCommands = useMemo(() => agentCustomization.commands ?? [], [agentCustomization.commands]);

	// info 设置页作为弹层栈底层：无弹层时 Esc 关闭设置页，有弹层时先关弹层
	// info base 注册保证子弹层 effect 先执行时也排在设置页之上
	useSettingsOverlayEscape(true, onClose, { base: true });

	useEffect(() => {
		const onResize = () => setSidebarWidth((w) => clampSettingsSidebarWidth(w));
		window.addEventListener('resize', onResize);
		return () => window.removeEventListener('resize', onResize);
	}, []);

	return (
		<div className="ref-settings-root" role="dialog" aria-modal="true" aria-label={t('settings.dialogAria')}>
			<div className="ref-settings-layout">
				<aside className="ref-settings-sidebar" style={{ width: sidebarWidth }}>
					<div className="ref-settings-sidebar-tools">
						<button
							type="button"
							className="ref-settings-icon-btn ref-settings-back-btn"
							onClick={(event) => {
								event.stopPropagation();
								onClose();
							}}
							aria-label={t('common.back')}
							title={t('common.back')}
						>
							<IconBack />
							<span className="ref-settings-back-btn-label">{t('common.back')}</span>
						</button>
					</div>
					<nav className="ref-settings-nav" aria-label={t('settings.navAria')}>
						{navItems.map((item) => (
							<button
								key={item.id}
								type="button"
								className={`ref-settings-nav-row ${nav === item.id ? 'is-active' : ''}`}
								onClick={() => {
									startNavTransition(() => {
										setNav(item.id);
										setEcosystemTab(null);
									});
								}}
							>
								<span className="ref-settings-nav-ico">{navIcon(item.id)}</span>
								<span className="ref-settings-nav-label">{item.label}</span>
							</button>
						))}
					</nav>
				</aside>

				<div
					className="ref-settings-resize-handle"
					role="separator"
					aria-orientation="vertical"
					aria-label={t('settings.resizeSidebarAria')}
					title={t('settings.resizeSidebarTitle')}
					onMouseDown={beginResizeSidebar}
					onDoubleClick={resetSidebarWidth}
				/>

				<div className="ref-settings-main">
					<div className="ref-settings-main-inner">
						{/* info key 含初始 tab：同导航不同 tab 的深链请求触发重挂载，落地到目标 tab */}
						<div key={`${nav}:${initialTab ?? ''}`} className="ref-settings-nav-swap">
							<div className="ref-settings-main-head">
								{/* info 市场页自带标题，壳层不再渲染避免重复 */}
								{hasSettingsNavOwnTitle(nav) ? null : (
									<h1 className="ref-settings-title">{t(NAV_TITLE_KEY[nav])}</h1>
								)}
								{navPending ? (
									<div className="ref-settings-nav-loading" role="status" aria-live="polite">
										<span className="ref-settings-nav-loading-spinner" aria-hidden />
										<span>{t('common.loading')}</span>
									</div>
								) : null}
							</div>

							{nav === 'general' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoGeneralSettingsPanel
										initialTab={initialTab === 'preferences' || initialTab === 'appearance' || initialTab === 'editor' || initialTab === 'autoUpdate' ? initialTab : undefined}
										shell={shell}
										locale={locale}
										setLocale={setLocale}
										onPersistLanguage={onPersistLanguage}
										startupWindowPreference={startupWindowPreference}
										onChangeStartupWindowPreference={onChangeStartupWindowPreference}
										providerIdentity={providerIdentity}
										onChangeProviderIdentity={onChangeProviderIdentity}
										globalProxy={globalProxy}
										onChangeGlobalProxy={onChangeGlobalProxy}
										downloadProxy={downloadProxy}
										onChangeDownloadProxy={onChangeDownloadProxy}
										roleModelSettings={roleModelSettings}
										onChangeRoleModelSettings={onChangeRoleModelSettings}
										modelEntries={modelEntries}
										modelProviders={modelProviders}
										colorMode={colorMode}
										onChangeColorMode={onChangeColorMode}
										effectiveColorScheme={effectiveColorScheme}
										appearanceSettings={appearanceSettings}
										onChangeAppearanceSettings={onChangeAppearanceSettings}
										editorSettings={editorSettings}
										onChangeEditorSettings={onChangeEditorSettings}
									/>
								</Suspense>
							) : null}

							{nav === 'knowledge' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoKnowledgeSettingsPanel />
								</Suspense>
							) : null}

							{nav === 'models' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoModelsSettingsPanel
										initialTab={
											initialTab === 'models' || initialTab === 'modelPricing' || initialTab === 'plan'
												? initialTab
												: undefined
										}
										shell={shell}
										threadId={threadId}
										locale={locale}
										defaultModel={defaultModel}
										modelProviders={modelProviders}
										modelEntries={modelEntries}
										providerIdentity={providerIdentity}
										providerIdentityOverrides={providerIdentityOverrides}
										providerProxyOverrides={providerProxyOverrides}
										providerPolicies={providerPolicies}
										onChangeProviderPolicies={onChangeProviderPolicies}
										onChangeModelProviders={onChangeModelProviders}
										onChangeModelEntries={onChangeModelEntries}
										onPickDefaultModel={onPickDefaultModel}
										onChangeProviderIdentityOverride={onChangeProviderIdentityOverride}
										onChangeProviderProxyOverride={onChangeProviderProxyOverride}
										showTransientToast={showTransientToast}
									/>
								</Suspense>
							) : null}

							{nav === 'agents' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoAgentsSettingsPanel
										initialTab={initialTab === 'agents' || initialTab === 'prompts' || initialTab === 'team' || initialTab === 'bots' ? initialTab : undefined}
										shell={shell}
										workspaceOpen={workspaceOpen}
										agentCustomization={agentCustomization}
										onChangeAgentCustomization={onChangeAgentCustomization}
										teamSettings={teamSettings}
										onChangeTeamSettings={onChangeTeamSettings}
										botIntegrations={botIntegrations}
										onChangeBotIntegrations={onChangeBotIntegrations}
										modelEntries={modelEntries}
										modelProviders={modelProviders}
										threadId={threadId ?? undefined}
									/>
								</Suspense>
							) : null}

							{nav === 'scheduler' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoSchedulerSettingsPanel />
								</Suspense>
							) : null}

							{nav === 'search' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoSearchSettingsPanel
										initialTab={initialTab === 'search' || initialTab === 'browser' || initialTab === 'indexing' ? initialTab : undefined}
										shell={shell}
										workspaceOpen={workspaceOpen}
										agentCustomization={agentCustomization}
										onChangeAgentCustomization={onChangeAgentCustomization}
									/>
								</Suspense>
							) : null}

						{nav === 'marketplace' ? (
							<Suspense fallback={<SettingsPanelSkeleton />}>
								<MemoMarketPanel
									shell={shell}
									workspaceOpen={workspaceOpen}
									mcpServers={mcpServers}
									inheritedMcpServers={inheritedMcpServers}
									onChangeMcpServers={onChangeMcpServers}
									onRefreshMcpStatuses={onRefreshMcpStatuses}
									onRefreshInheritedMcpStatuses={onRefreshInheritedMcpStatuses}
									onRefreshInheritedMcpServers={onRefreshInheritedMcpServers}
									inheritedSkillSlugs={marketInheritedSkillSlugs}
									onRefreshDiskSkills={onRefreshDiskSkills}
									onRefreshGlobalSkills={onRefreshGlobalSkills}
									onManage={handleMarketManage}
									localRules={marketLocalRules}
									localCommands={marketLocalCommands}
								/>
							</Suspense>
						) : null}

							{nav === 'ecosystem' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoEcosystemPanel
										value={agentCustomization}
										onChange={onChangeAgentCustomization}
										initialTab={ecosystemTab ?? undefined}
										renderSkills={renderEcosystemSkills}
										renderPlugins={renderEcosystemPlugins}
										renderMcp={renderEcosystemMcp}
										renderRules={renderEcosystemRules}
									/>
								</Suspense>
							) : null}

							{nav === 'externalCalls' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoExternalCallsPanel
										value={capabilitySettings}
										onChange={onChangeCapabilitySettings}
										shell={shell}
									/>
								</Suspense>
							) : null}

							{nav === 'tools' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoToolsSettingsPanel
										initialTab={
											initialTab === 'codeCli' || initialTab === 'languageServers'
												? initialTab
												: undefined
										}
										shell={shell}
									/>
								</Suspense>
							) : null}

							{nav === 'localModels' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoLocalModelsPanel shell={shell} />
								</Suspense>
							) : null}

							{nav === 'pet' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoPetSettingsPanel />
								</Suspense>
							) : null}

							{nav === 'persona' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoPersonaSettingsPanel shell={shell} />
								</Suspense>
							) : null}

							{nav === 'diagnostics' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoDiagnosticsPanel shell={shell} />
								</Suspense>
							) : null}

							{nav === 'sessionTransfer' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoSessionTransferPanel
										threadId={threadId ?? null}
										threadTitle={threadTitle ?? null}
										workspaceRoot={workspaceRoot ?? null}
									/>
								</Suspense>
							) : null}

							{nav === 'phase7' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoPhase7Panel />
								</Suspense>
							) : null}
						</div>
					</div>
				</div>
			</div>
		</div>
	);
});
