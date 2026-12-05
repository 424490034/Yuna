/**
 * 设置页聚合面板宿主（市场/生态）：从智能体域与 MCP 域取数并组装渲染插槽。
 * 宿主只订阅相关域，域值未变化时跟随设置页壳层跳过重渲染。
 */

import { Suspense, lazy, memo, useCallback, useMemo } from 'react';
import type { ComponentType } from 'react';
import { useI18n } from '../../i18n';
import type { SettingsPageProps } from '../../types/settingsNav';
import { useAgentsSettingsDomain, useMcpSettingsDomain } from './settingsDomains';
import { SettingsPanelSkeleton } from './SettingsPanelSkeleton';
import type { EcosystemTabId } from './ecosystem/EcosystemPanel';

/**
 * 带一次自动重试的 lazy 加载：vite dev 依赖重优化会让旧模块图里的动态 import
 * 瞬时失效（fetch 旧 chunk 报 Failed to fetch dynamically imported module），
 * React.lazy 会缓存 rejected 结果导致面板永久进错误边界，这里失败后立即重试一次。
 */
function lazyWithRetry<M, P>(importer: () => Promise<M>, pick: (module: M) => ComponentType<P>): ComponentType<P> {
	return lazy(async () => {
		try {
			return { default: pick(await importer()) };
		} catch {
			return { default: pick(await importer()) };
		}
	});
}

const MarketPanel = lazyWithRetry(() => import('./market/MarketPanel'), (m) => m.MarketPanel);
const EcosystemPanel = lazyWithRetry(() => import('./ecosystem/EcosystemPanel'), (m) => m.EcosystemPanel);
const EcosystemSkillsTab = lazyWithRetry(
	() => import('./ecosystem/EcosystemSkillsTab'),
	(m) => m.EcosystemSkillsTab,
);
const SettingsPluginsPanel = lazyWithRetry(
	() => import('./SettingsPluginsPanel'),
	(m) => m.SettingsPluginsPanel,
);
const SettingsMcpPanel = lazyWithRetry(() => import('./SettingsMcpPanel'), (m) => m.SettingsMcpPanel);
const SettingsAgentPanel = lazyWithRetry(() => import('./SettingsAgentPanel'), (m) => m.SettingsAgentPanel);

/** 市场面板宿主的壳层入参 */
interface MarketPanelHostProps {
	/** 渲染进程 shell */
	shell: SettingsPageProps['shell'];
	/** 工作区是否打开 */
	workspaceOpen: boolean;
	/** 「管理」跳生态页对应 tab */
	onManage: (tab: 'skills' | 'plugins' | 'mcp') => void;
}

/** 市场面板宿主：订阅 MCP 域并从智能体域派生已装技能/本地规则命令 */
export const MarketPanelHost = memo(function MarketPanelHost(props: MarketPanelHostProps) {
	const mcp = useMcpSettingsDomain();
	const agents = useAgentsSettingsDomain();
	const inheritedSkillSlugs = useMemo(
		() =>
			(agents.agentCustomization.skills ?? [])
				.filter((s) => s.id.startsWith('global-skill-') || s.id.startsWith('plugin-skill-'))
				.map((s) => s.slug)
				.filter((slug) => slug.length > 0),
		[agents.agentCustomization.skills],
	);
	const localRules = useMemo(() => agents.agentCustomization.rules ?? [], [agents.agentCustomization.rules]);
	const localCommands = useMemo(
		() => agents.agentCustomization.commands ?? [],
		[agents.agentCustomization.commands],
	);
	return (
		<Suspense fallback={<SettingsPanelSkeleton />}>
			<MarketPanel
				shell={props.shell}
				workspaceOpen={props.workspaceOpen}
				mcpServers={mcp.mcpServers}
				inheritedMcpServers={mcp.inheritedMcpServers}
				onChangeMcpServers={mcp.onChangeMcpServers}
				onRefreshMcpStatuses={mcp.onRefreshMcpStatuses}
				onRefreshInheritedMcpStatuses={mcp.onRefreshInheritedMcpStatuses}
				onRefreshInheritedMcpServers={mcp.onRefreshInheritedMcpServers}
				inheritedSkillSlugs={inheritedSkillSlugs}
				onRefreshDiskSkills={agents.onRefreshDiskSkills}
				onRefreshGlobalSkills={agents.onRefreshGlobalSkills}
				onManage={props.onManage}
				localRules={localRules}
				localCommands={localCommands}
			/>
		</Suspense>
	);
});

/** 生态面板宿主的壳层入参 */
interface EcosystemPanelHostProps {
	/** 初始 tab（市场页「管理」跳转落点） */
	initialTab?: EcosystemTabId;
	/** 渲染进程 shell */
	shell: SettingsPageProps['shell'];
	/** 工作区是否打开 */
	workspaceOpen: boolean;
}

/** 生态面板宿主：技能/MCP/规则插槽在本层绑定最新域值 */
export const EcosystemPanelHost = memo(function EcosystemPanelHost(props: EcosystemPanelHostProps) {
	const agents = useAgentsSettingsDomain();
	const mcp = useMcpSettingsDomain();
	const { locale } = useI18n();
	const { workspaceOpen, shell } = props;

	const renderSkills = useCallback(
		() => (
			<EcosystemSkillsTab
				value={agents.agentCustomization}
				onChange={agents.onChangeAgentCustomization}
				workspaceOpen={agents.workspaceOpen}
				{...(agents.onOpenSkillCreator ? { onOpenSkillCreator: agents.onOpenSkillCreator } : {})}
				{...(agents.onOpenWorkspaceSkillFile
					? { onOpenWorkspaceSkillFile: agents.onOpenWorkspaceSkillFile }
					: {})}
				{...(agents.onDeleteWorkspaceSkillDisk
					? { onDeleteWorkspaceSkillDisk: agents.onDeleteWorkspaceSkillDisk }
					: {})}
				{...(agents.onRefreshDiskSkills ? { onRefreshDiskSkills: agents.onRefreshDiskSkills } : {})}
				{...(agents.onRefreshGlobalSkills ? { onRefreshGlobalSkills: agents.onRefreshGlobalSkills } : {})}
			/>
		),
		[
			agents.agentCustomization,
			agents.onChangeAgentCustomization,
			agents.workspaceOpen,
			agents.onOpenSkillCreator,
			agents.onOpenWorkspaceSkillFile,
			agents.onDeleteWorkspaceSkillDisk,
			agents.onRefreshDiskSkills,
			agents.onRefreshGlobalSkills,
		],
	);

	const renderPlugins = useCallback(
		() => <SettingsPluginsPanel shell={shell} workspaceOpen={workspaceOpen} />,
		[shell, workspaceOpen],
	);

	const renderMcp = useCallback(
		() => (
			<SettingsMcpPanel
				servers={mcp.mcpServers}
				statuses={mcp.mcpStatuses}
				onChangeServers={mcp.onChangeMcpServers}
				onRefreshStatuses={mcp.onRefreshMcpStatuses}
				onStartServer={mcp.onStartMcpServer}
				onStopServer={mcp.onStopMcpServer}
				onRestartServer={mcp.onRestartMcpServer}
				inheritedServers={mcp.inheritedMcpServers}
				inheritedStatuses={mcp.inheritedMcpStatuses}
				inheritedOverrides={mcp.inheritedMcpOverrides}
				onToggleInheritedServer={mcp.onToggleInheritedMcpServer}
				onRefreshInheritedStatuses={mcp.onRefreshInheritedMcpStatuses}
				onRefreshInheritedServers={mcp.onRefreshInheritedMcpServers}
				shell={mcp.shell}
				mcpStartupTimeoutMs={mcp.mcpStartupTimeoutMs}
				onChangeMcpStartupTimeoutMs={mcp.onChangeMcpStartupTimeoutMs}
			/>
		),
		[
			mcp.mcpServers,
			mcp.mcpStatuses,
			mcp.onChangeMcpServers,
			mcp.onRefreshMcpStatuses,
			mcp.onStartMcpServer,
			mcp.onStopMcpServer,
			mcp.onRestartMcpServer,
			mcp.inheritedMcpServers,
			mcp.inheritedMcpStatuses,
			mcp.inheritedMcpOverrides,
			mcp.onToggleInheritedMcpServer,
			mcp.onRefreshInheritedMcpStatuses,
			mcp.onRefreshInheritedMcpServers,
			mcp.shell,
			mcp.mcpStartupTimeoutMs,
			mcp.onChangeMcpStartupTimeoutMs,
		],
	);

	const renderRules = useCallback(
		() => (
			<SettingsAgentPanel
				value={agents.agentCustomization}
				onChange={agents.onChangeAgentCustomization}
				locale={locale}
				workspaceOpen={agents.workspaceOpen}
			/>
		),
		[agents.agentCustomization, agents.onChangeAgentCustomization, agents.workspaceOpen, locale],
	);

	return (
		<Suspense fallback={<SettingsPanelSkeleton />}>
			<EcosystemPanel
				value={agents.agentCustomization}
				onChange={agents.onChangeAgentCustomization}
				initialTab={props.initialTab}
				renderSkills={renderSkills}
				renderPlugins={renderPlugins}
				renderMcp={renderMcp}
				renderRules={renderRules}
			/>
		</Suspense>
	);
});
