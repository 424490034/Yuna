import { readLocal, writeLocal } from '../../utils/localStore';
import { Suspense, lazy, memo, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import type { SettingsNavId, SettingsNavTabId, SettingsPageProps } from '../../types/settingsNav';
import { ALL_SETTINGS_NAV_IDS, hasSettingsNavOwnTitle, resolveSettingsNavRequest } from '../../types/settingsNav';
import type { EcosystemTabId } from './ecosystem/EcosystemPanel';
import { useI18n } from '../../i18n';
import { SettingsPanelSkeleton } from './SettingsPanelSkeleton';
import {
	AgentsPanelHost,
	ExternalCallsPanelHost,
	GeneralPanelHost,
	ModelsPanelHost,
	SearchPanelHost,
	ToolsPanelHost,
} from './settingsPanelHosts';
import { EcosystemPanelHost, MarketPanelHost } from './settingsAggregateHosts';
import { useSettingsOverlayEscape } from './settingsOverlayStack';
import { SettingsGlobalSearch } from './SettingsGlobalSearch';
import type { SettingsSearchTarget } from './settingsGlobalSearchCore';
import { orderSettingsNavIds } from './settingsSectionOrder';
import { SettingsFieldAux } from './SettingsFieldAux';
import {
	isRenderablePluginSlotRegistration,
	pluginSlotRegistry,
	resolvePluginSlotTitle,
	type PluginSlotContext,
	type PluginSlotRegistration,
} from '../../extensions/pluginSlotsCore';
import {
	getDshSettingsShellStore,
} from '../../extensions/dshRuntime/dshSettingsShellStore';
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import { PluginSlotGroup } from '../../extensions/PluginSlotGroups';

const KnowledgeSettingsPanel = lazy(() =>
	import('./knowledge/KnowledgeSettingsPanel').then((m) => ({ default: m.KnowledgeSettingsPanel })),
);
const SettingsDiagnosticsPanel = lazy(() =>
	import('./SettingsDiagnosticsPanel').then((m) => ({ default: m.SettingsDiagnosticsPanel })),
);
const AgentPresetSettingsPanel = lazy(() =>
	import('./agentPreset/AgentPresetSettingsPanel').then((m) => ({ default: m.AgentPresetSettingsPanel })),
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
const PetSettingsPanel = lazy(() =>
	import('./pet/PetSettingsPanel').then((m) => ({ default: m.PetSettingsPanel })),
);
const PersonaSettingsPanel = lazy(() =>
	import('./persona/PersonaSettingsPanel').then((m) => ({ default: m.PersonaSettingsPanel })),
);

// info 无设置域依赖的静态面板：壳层变化即可满足刷新
const MemoPetSettingsPanel = memo(PetSettingsPanel);
const MemoPersonaSettingsPanel = memo(PersonaSettingsPanel);
const MemoKnowledgeSettingsPanel = memo(KnowledgeSettingsPanel);
const MemoSchedulerSettingsPanel = memo(SchedulerSettingsPanel);
const MemoLocalModelsPanel = memo(LocalModelsPanel);
const MemoDiagnosticsPanel = memo(SettingsDiagnosticsPanel);
const MemoSessionTransferPanel = memo(SettingsSessionTransferPanel);
const MemoPhase7Panel = memo(SettingsPhase7Panel);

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
	agentPresets: 'settings.title.agentPresets',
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

/** 生成侧栏导航项（白名单全集按显式分区顺序排列，缺失项安全保留在末尾） */
/** 各导航的分组导语 i18n key（未列出的导航不渲染导语） */
const NAV_LEAD_KEY: Partial<Record<SettingsNavId, string>> = {
	general: 'settings.lead.general',
	knowledge: 'settings.lead.knowledge',
	models: 'settings.lead.models',
	agents: 'settings.lead.agents',
	agentPresets: 'settings.lead.agentPresets',
	scheduler: 'settings.lead.scheduler',
	search: 'settings.lead.search',
	ecosystem: 'settings.lead.ecosystem',
	externalCalls: 'settings.lead.externalCalls',
	tools: 'settings.lead.tools',
	localModels: 'settings.lead.localModels',
	pet: 'settings.lead.pet',
	persona: 'settings.lead.persona',
	diagnostics: 'settings.lead.diagnostics',
	sessionTransfer: 'settings.lead.sessionTransfer',
	phase7: 'settings.lead.phase7',
};

/** 生成侧栏导航项（按白名单顺序） */
function navItemsForT(t: (key: string) => string): NavItem[] {
	return orderSettingsNavIds(ALL_SETTINGS_NAV_IDS).map((id) => ({ id, label: t(`settings.nav.${id}`) }));
}

const SETTINGS_SIDEBAR_KEY = 'yuna:settings-sidebar-w-v1';

/** 插件设置分区（官方 settings.section 账本中的一项导航投影） */
type PluginSettingsSection = {
	/** 分区 id（官方 descriptor.id；sidebar.settings store seat openSection 落点） */
	sectionId: string;
	/** 分区标题（官方 label） */
	title: string;
	/** 排序（官方 options.order；数值小靠前） */
	order: number;
};

/** 读取官方设置分区标题；label 与 meta.title 均允许读取期重译。 */
function resolveSettingsSectionTitle(registration: PluginSlotRegistration): string {
	const optionLabel = registration.options?.label;
	if (typeof optionLabel === 'string' && optionLabel.trim()) {
		return optionLabel.trim();
	}
	if (typeof optionLabel === 'function') {
		try {
			const resolved = optionLabel();
			if (typeof resolved === 'string' && resolved.trim()) {
				return resolved.trim();
			}
		} catch {
			// 插件标签读取失败时继续使用注册元数据，不让单个标签击垮设置壳。
		}
	}
	return resolvePluginSlotTitle(registration.meta) ?? registration.pluginId;
}
const SETTINGS_SIDEBAR_DEFAULT = 260;
const SETTINGS_SIDEBAR_MIN = 200;
const SETTINGS_SIDEBAR_MAX = 480;
/** 通用页已由宿主承接的 DSH 内置设置贡献（外观/字号统一走宿主外观 tab） */
const HOST_OWNED_GENERAL_PLUGIN_IDS = ['bundle:ui-theme'] as const;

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

/** 外部调用导航图标（外链箭头） */
function IconExternalCallNav({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M14 4h6v6" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M20 4l-8.5 8.5" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M19 14v4.5A1.5 1.5 0 0 1 17.5 20h-11A1.5 1.5 0 0 1 5 18.5v-11A1.5 1.5 0 0 1 6.5 6H11" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 按导航 id 返回侧栏图标 */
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
		case 'agentPresets':
			return <IconTerminalNav />;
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

/** 设置页壳层入参：仅结构/会话相关，设置域值由域 store 下发 */
interface SettingsPageContentProps {
	/** 关闭设置页 */
	onClose: () => void;
	/** 外部导航请求 */
	initialNav: SettingsPageProps['initialNav'];
	/** 当前会话 id */
	threadId?: string | null;
	/** 当前会话标题 */
	threadTitle?: string | null;
	/** 当前工作区根路径 */
	workspaceRoot?: string | null;
	/** 渲染进程 shell */
	shell: SettingsPageProps['shell'];
	/** 工作区是否打开 */
	workspaceOpen: boolean;
	/** 全量保存是否进行中 */
	isPersistingSettings?: boolean;
}

/** 设置页壳层内容：只接收结构性 props，设置域字段变化不重渲染本层与导航 */
export const SettingsPageContent = memo(function SettingsPageContent(props: SettingsPageContentProps) {
	const { onClose, initialNav, threadId, threadTitle, workspaceRoot, shell, workspaceOpen, isPersistingSettings } = props;
	const { t } = useI18n();
	const navItems = useMemo(() => navItemsForT(t), [t]);
	// info 插件设置分区（官方 settings.section）：导航与正文消费同一份注册账本。
	const pluginSlotVersion = useSyncExternalStore(
		pluginSlotRegistry.subscribe,
		pluginSlotRegistry.getVersion,
		pluginSlotRegistry.getVersion,
	);
	const pluginSections = useMemo<PluginSettingsSection[]>(() => {
		void pluginSlotVersion;
		const seen = new Set<string>();
		const nativeNavIds = new Set<string>(ALL_SETTINGS_NAV_IDS);
		const sections: PluginSettingsSection[] = [];
		for (const entry of pluginSlotRegistry.list('settings.section')) {
			const sectionId = entry.entryId ?? entry.cellKey ?? entry.options?.id ?? entry.pluginId;
			// info 插件分区与宿主一级导航同 id 时由宿主页面承接，避免出现重复/空白分区
			if (!sectionId || seen.has(sectionId) || nativeNavIds.has(sectionId)) {
				continue;
			}
			seen.add(sectionId);
			sections.push({
				sectionId,
				title: resolveSettingsSectionTitle(entry),
				order: entry.options?.order ?? entry.order ?? 0,
			});
		}
		return sections;
	}, [pluginSlotVersion]);
	const hasSettingsHeader = useMemo(() => {
		void pluginSlotVersion;
		return pluginSlotRegistry.list('settings.header').some(isRenderablePluginSlotRegistration);
	}, [pluginSlotVersion]);
	const [pluginSection, setPluginSection] = useState<string | null>(null);
	// info 官方 sidebar.settings store seat：插件 openSection(id) 把对话框落到指定分区，
	//      对话框已开时此处直接切换分区（关闭态弹出由 useSettings 联动）
	const settingsShellSnapshot = useSyncExternalStore(
		getDshSettingsShellStore().subscribe,
		getDshSettingsShellStore().getSnapshot,
		getDshSettingsShellStore().getSnapshot,
	);
	const lastSettingsShellSnapshotRef = useRef(settingsShellSnapshot);
	const pendingSettingsSectionRef = useRef<string | null>(
		settingsShellSnapshot.open ? settingsShellSnapshot.activeId : null,
	);
	useEffect(() => {
		const shellChanged = lastSettingsShellSnapshotRef.current !== settingsShellSnapshot;
		lastSettingsShellSnapshotRef.current = settingsShellSnapshot;
		const activeId = settingsShellSnapshot.activeId;
		if (!settingsShellSnapshot.open || !activeId) {
			pendingSettingsSectionRef.current = null;
			return;
		}
		// 只有插件槽位列表变化时，绝不重放已经消费过的旧 general 请求。
		if (shellChanged) {
			pendingSettingsSectionRef.current = activeId;
		}
		const targetId = pendingSettingsSectionRef.current;
		if (!targetId) {
			return;
		}
		const pluginMatch = pluginSections.find((section) => section.sectionId === targetId);
		if (pluginMatch) {
			pendingSettingsSectionRef.current = null;
			setPluginSection(pluginMatch.sectionId);
			return;
		}
		const nativeMatch = ALL_SETTINGS_NAV_IDS.find((id) => id === targetId);
		if (nativeMatch) {
			pendingSettingsSectionRef.current = null;
			setPluginSection(null);
			setNav(nativeMatch);
		}
	}, [settingsShellSnapshot, pluginSections]);
	/** 当前激活的插件分区（渲染判定与标题回落用） */
	const activePluginSection = pluginSections.find((section) => section.sectionId === pluginSection) ?? null;
	// info 旧导航 id 经重定向映射解析为一级导航 + 聚合面板初始 tab
	const resolvedInitial = useMemo(() => resolveSettingsNavRequest(initialNav), [initialNav]);
	// info 设置壳槽位上下文（官方 settings.notice/action 等非会话槽共用；引用稳定防 Outlet 反复重渲染）
	const settingsSlotContext = useMemo<PluginSlotContext>(
		() => ({
			threadId: null,
			workspaceRoot: workspaceRoot ?? null,
			activeWorkflowId: null,
			t,
		}),
		[t, workspaceRoot],
	);
	// info 通用页的插件贡献上下文：屏蔽宿主已自有外观/字号面板的内置主题设置行
	const generalSettingsSlotContext = useMemo<PluginSlotContext>(
		() => ({ ...settingsSlotContext, excludePluginIds: HOST_OWNED_GENERAL_PLUGIN_IDS }),
		[settingsSlotContext],
	);
	const [nav, setNav] = useState<SettingsNavId>(resolvedInitial.nav);
	// info 当前分组导语键；未配置的导航不渲染导语
	const navLeadKey = NAV_LEAD_KEY[nav];
	const [initialTab, setInitialTab] = useState(resolvedInitial.tab);
	// info 市场页「管理」跳转生态页时携带的目标 tab；旧能力源深链解析为来源视图
	const [ecosystemTab, setEcosystemTab] = useState<EcosystemTabId | null>(() =>
		toEcosystemTab(resolvedInitial.tab),
	);
	const [sidebarWidth, setSidebarWidth] = useState(() => readSettingsSidebarWidth());
	const [navPending, startNavTransition] = useTransition();
	// info 搜索选中后的分区高亮标记（取值 nav:tab，短暂展示后清除）
	const [searchHighlight, setSearchHighlight] = useState<string | null>(null);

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
			setPluginSection(null);
		});
	}, [resolvedInitial]);

	/** 市场页「管理」跳转生态页：引用稳定，避免市场面板因内联回调重渲染 */
	const handleMarketManage = useCallback((tab: EcosystemTabId) => {
		startNavTransitionRef.current(() => {
			setEcosystemTab(tab);
			setNav('ecosystem');
		});
	}, []);

	/** 搜索结果跳转：切换一级导航并落到目标分区，同时标记分区高亮 */
	const handleSearchNavigate = useCallback((target: SettingsSearchTarget) => {
		startNavTransitionRef.current(() => {
			setNav(target.nav);
			setInitialTab(target.tab);
			setEcosystemTab(target.nav === 'ecosystem' && target.tab === 'sources' ? 'sources' : null);
			// info 搜索跳转落回宿主分区，清除插件分区激活态避免主区仍渲染插件正文
			setPluginSection(null);
		});
		setSearchHighlight(`${target.nav}:${target.tab ?? ''}`);
	}, []);

	// info 搜索定位高亮短暂展示后自动清除，避免长期占据视觉
	useEffect(() => {
		if (!searchHighlight) {
			return;		}
		const timer = window.setTimeout(() => setSearchHighlight(null), 1800);
		return () => window.clearTimeout(timer);
	}, [searchHighlight]);

	// info 设置页作为弹层栈底层：Esc 不关闭设置页（escape=ignore），有子弹层时仍先关子弹层
	// info base 注册保证子弹层 effect 先执行时也排在设置页之上
	useSettingsOverlayEscape(true, onClose, { base: true, escape: 'ignore' });

	useEffect(() => {
		const onResize = () => setSidebarWidth((w) => clampSettingsSidebarWidth(w));
		window.addEventListener('resize', onResize);
		return () => window.removeEventListener('resize', onResize);
	}, []);

	const dialogTitleId = useId();

	return (
		<div
			className="ref-settings-root"
			role="dialog"
			aria-modal="true"
			aria-label={hasSettingsHeader ? undefined : t('settings.dialogAria')}
			aria-labelledby={hasSettingsHeader ? dialogTitleId : undefined}
		>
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
							disabled={isPersistingSettings === true}
							aria-label={t('common.back')}
							title={t('common.back')}
						>
							<IconBack />
							<span className="ref-settings-back-btn-label">
								<PluginSlotOutlet
									slotId="settings.close"
									context={settingsSlotContext}
									fallback={t('common.back')}
								/>
							</span>
						</button>
					</div>
					<SettingsGlobalSearch onNavigate={handleSearchNavigate} />
					<nav className="ref-settings-nav" aria-label={t('settings.navAria')}>
						{navItems.map((item) => (
							<button
								key={item.id}
								type="button"
								data-settings-nav-id={item.id}
								className={`ref-settings-nav-row ${nav === item.id && pluginSection === null ? 'is-active' : ''}`}
								onClick={() => {
									startNavTransition(() => {
										setNav(item.id);
										setEcosystemTab(null);
										setPluginSection(null);
									});
								}}
							>
								<span className="ref-settings-nav-ico">{navIcon(item.id)}</span>
								<span className="ref-settings-nav-label">{item.label}</span>
							</button>
						))}
						{/* info 插件设置分区（官方 settings.section）：追加在宿主分区之后，按官方 order 排序 */}
						{[...pluginSections]
							.sort((a, b) => a.order - b.order)
							.map((section) => {
								const isActive = pluginSection === section.sectionId;
								return (
									<button
										key={`plugin:${section.sectionId}`}
										type="button"
										data-settings-nav-plugin-section={section.sectionId}
										className={`ref-settings-nav-row ${isActive ? 'is-active' : ''}`}
										onClick={() => {
											startNavTransition(() => setPluginSection(section.sectionId));
										}}
									>
										<span className="ref-settings-nav-ico">
											<PluginSlotOutlet
												slotId="settings.section.icon"
												context={settingsSlotContext}
												ownerProps={{ size: 16, active: isActive }}
												only={section.sectionId}
												fallback={navIcon('ecosystem')}
											/>
										</span>
										<span className="ref-settings-nav-label">{section.title}</span>
									</button>
								);
							})}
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
						<div
							key={`${nav}:${initialTab ?? ''}`}
							className={`ref-settings-nav-swap${searchHighlight ? ' is-search-highlight' : ''}`}
						>
							<div className="ref-settings-main-head">
								<div id={dialogTitleId} className="ref-settings-heading-slot">
									<PluginSlotOutlet
										slotId="settings.header"
										context={settingsSlotContext}
										fallback={
											hasSettingsNavOwnTitle(nav) || activePluginSection ? null : (
												<h1 className="ref-settings-title">{t(NAV_TITLE_KEY[nav])}</h1>
											)
										}
									/>
								</div>
								{navPending ? (
									<div className="ref-settings-nav-loading" role="status" aria-live="polite">
										<span className="ref-settings-nav-loading-spinner" aria-hidden />
										<span>{t('common.loading')}</span>
									</div>
								) : null}
								{isPersistingSettings ? (
									<div className="ref-settings-save-status" role="status" aria-live="polite">
										<span className="ref-settings-save-status-spinner" aria-hidden />
										<span>{t('settings.persistence.saving')}</span>
									</div>
								) : null}
								{/* info 官方 settings.action 槽（第四轮 P1）：头部操作区（list） */}
								<PluginSlotOutlet
									slotId="settings.action"
									context={settingsSlotContext}
								/>
							</div>

							{/* 分组导语：说明当前设置分组的作用范围（插件分区正文自带导语，壳层不渲染） */}
							{navLeadKey && !activePluginSection ? <SettingsFieldAux lead={t(navLeadKey)} /> : null}

							{/* 官方设置正文：与导航消费同一 settings.section，并通过 close owner 传递离开动作。 */}
							{activePluginSection ? (
								<PluginSlotOutlet
									slotId="settings.section"
									context={settingsSlotContext}
									ownerProps={{ close: onClose }}
									only={activePluginSection.sectionId}
								/>
							) : null}

							{!activePluginSection && nav === 'general' ? (
								<>
									<PluginSlotGroup
										slotIds={[
											'settings.general.group',
											'settings.general.item',
											// DSH 官方主题插件的外观与字号项已并入 Yuna「外观」Tab，这里按插件归属屏蔽，避免两套外观设置并存
											'settings.general.group.display.item',
											'settings.general.group.interaction.item',
											'settings.general.group.notifications.item',
											'settings.general.group.data.item',
											'settings.general.group.updates.item',
											'settings.remoteConnection.content',
											'settings.remoteConnection.extensions',
											'configuration',
										]}
										context={generalSettingsSlotContext}
									/>
									<GeneralPanelHost
										initialTab={initialTab === 'preferences' || initialTab === 'appearance' || initialTab === 'editor' || initialTab === 'autoUpdate' ? initialTab : undefined}
									/>
								</>
							) : null}

							{!activePluginSection && nav === 'knowledge' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoKnowledgeSettingsPanel threadId={threadId} workspaceRoot={workspaceRoot} />
								</Suspense>
							) : null}

							{!activePluginSection && nav === 'models' ? (
								<>
									<PluginSlotGroup
										slotIds={[
											'settings.models.footer',
											'settings.models.provider-card',
											'settings.models.sign-in',
										]}
										context={settingsSlotContext}
									/>
									<ModelsPanelHost
										initialTab={
											initialTab === 'models' || initialTab === 'modelPricing' || initialTab === 'plan'
												? initialTab
												: undefined
										}
										threadId={threadId}
									/>
								</>
							) : null}

							{!activePluginSection && nav === 'agents' ? (
								<AgentsPanelHost
									initialTab={initialTab === 'agents' || initialTab === 'prompts' || initialTab === 'team' || initialTab === 'bots' ? initialTab : undefined}
									threadId={threadId ?? undefined}
								/>
							) : null}

							{!activePluginSection && nav === 'agentPresets' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<AgentPresetSettingsPanel shell={shell} />
								</Suspense>
							) : null}

							{!activePluginSection && nav === 'scheduler' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoSchedulerSettingsPanel />
								</Suspense>
							) : null}

							{!activePluginSection && nav === 'search' ? (
								<SearchPanelHost
									initialTab={initialTab === 'search' || initialTab === 'browser' || initialTab === 'indexing' ? initialTab : undefined}
								/>
							) : null}

							{!activePluginSection && nav === 'marketplace' ? (
								<MarketPanelHost
									shell={shell}
									workspaceOpen={workspaceOpen}
									onManage={handleMarketManage}
								/>
							) : null}

							{!activePluginSection && nav === 'ecosystem' ? (
								<EcosystemPanelHost
									initialTab={ecosystemTab ?? undefined}
									shell={shell}
								/>
							) : null}

							{!activePluginSection && nav === 'externalCalls' ? <ExternalCallsPanelHost /> : null}

							{!activePluginSection && nav === 'tools' ? (
								<ToolsPanelHost
									initialTab={
										initialTab === 'codeCli' || initialTab === 'languageServers'
											? initialTab
											: undefined
									}
								/>
							) : null}

							{!activePluginSection && nav === 'localModels' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoLocalModelsPanel shell={shell} />
								</Suspense>
							) : null}

							{!activePluginSection && nav === 'pet' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoPetSettingsPanel />
								</Suspense>
							) : null}

							{!activePluginSection && nav === 'persona' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoPersonaSettingsPanel shell={shell} />
								</Suspense>
							) : null}

							{!activePluginSection && nav === 'diagnostics' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoDiagnosticsPanel shell={shell} />
								</Suspense>
							) : null}

							{!activePluginSection && nav === 'sessionTransfer' ? (
								<Suspense fallback={<SettingsPanelSkeleton />}>
									<MemoSessionTransferPanel
										threadId={threadId ?? null}
										threadTitle={threadTitle ?? null}
										workspaceRoot={workspaceRoot ?? null}
									/>
								</Suspense>
							) : null}

							{!activePluginSection && nav === 'phase7' ? (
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
