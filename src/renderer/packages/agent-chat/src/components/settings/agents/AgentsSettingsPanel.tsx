/**
 * 智能体聚合设置面板：行为 / 提示词 / 团队 / 机器人 四 tab。
 */

import { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import type { AgentCustomization, TeamSettings } from '../../../types/agentSettingsTypes';
import type { BotIntegrationConfig } from '../../../types/botSettingsTypes';
import type { UserModelEntry, UserLlmProvider } from '../../../utils/modelCatalog';
import { useI18n } from '../../../i18n';
import { SettingsTabBody, SettingsTabGroup, type SettingsTabDefinition } from '../settingsTabGroup';
import { SETTINGS_TAB_ORDER } from '../settingsSectionOrder';
import { SettingsTabPanel } from '../settingsTabBar.styles';
import { SettingsPanelSkeleton } from '../SettingsPanelSkeleton';
import { SettingsCollabShareCard } from '../SettingsCollabShareCard';

const SettingsAgentBehaviorPanel = lazy(() =>
	import('../SettingsAgentBehaviorPanel').then((m) => ({ default: m.SettingsAgentBehaviorPanel })),
);
const SettingsPromptPanelContainer = lazy(() =>
	import('../SettingsPromptPanelContainer').then((m) => ({ default: m.SettingsPromptPanelContainer })),
);
const SettingsTeamPanel = lazy(() => import('../SettingsTeamPanel').then((m) => ({ default: m.SettingsTeamPanel })));
const SettingsBotsPanel = lazy(() => import('../SettingsBotsPanel').then((m) => ({ default: m.SettingsBotsPanel })));

/** 智能体聚合面板 tab id */
export type AgentsSettingsTabId = 'agents' | 'prompts' | 'team' | 'bots';

/** 面板入参（自 SettingsPage 透传） */
export interface AgentsSettingsPanelProps {
	/** 初始 tab（旧导航重定向落点） */
	initialTab?: AgentsSettingsTabId;
	/** 渲染进程 shell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 工作区是否打开 */
	workspaceOpen: boolean;
	/** 智能体配置 */
	agentCustomization: AgentCustomization;
	/** 智能体配置变更 */
	onChangeAgentCustomization: (v: AgentCustomization) => void;
	/** 团队设置 */
	teamSettings: TeamSettings;
	/** 团队设置变更 */
	onChangeTeamSettings: (v: TeamSettings) => void;
	/** 机器人集成配置 */
	botIntegrations: BotIntegrationConfig[];
	/** 机器人集成配置变更 */
	onChangeBotIntegrations: (v: BotIntegrationConfig[]) => void;
	/** 模型条目 */
	modelEntries: UserModelEntry[];
	/** 提供商列表 */
	modelProviders: UserLlmProvider[];
	/** 当前线程标识（协作共享目标） */
	threadId?: string;
}

/**
 * 智能体聚合设置面板
 */
export function AgentsSettingsPanel(props: AgentsSettingsPanelProps) {
	const { t } = useI18n();
	const initialTab = props.initialTab ?? 'agents';
	const [tab, setTab] = useState<AgentsSettingsTabId>(initialTab);
	// info 已访问 tab 集合：首次访问才挂载，避免打开智能体设置即执行全部子面板的挂载副作用
	const [visited, setVisited] = useState<ReadonlySet<AgentsSettingsTabId>>(() => new Set([initialTab]));

	/** 切换 tab（登记首次访问） */
	const handleTabChange = useCallback((next: AgentsSettingsTabId) => {
		setTab(next);
		setVisited((prev) => {
			if (prev.has(next)) {
				return prev;
			}
			const nextVisited = new Set(prev);
			nextVisited.add(next);
			return nextVisited;
		});
	}, []);

	/** Tab 文案定义 */
	const tabs = useMemo<SettingsTabDefinition<AgentsSettingsTabId>[]>(
		() => [
			{ id: 'agents', label: t('settings.tab.agents') },
			{ id: 'prompts', label: t('settings.tab.prompts') },
			{ id: 'team', label: t('settings.tab.team') },
			{ id: 'bots', label: t('settings.tab.bots') },
		],
		[t],
	);
	// info 各 tab 内容元素按依赖缓存：仅切换 tab 时复用引用，隐藏且内容未变的子树不重渲染
	const agentsBody = useMemo(
		() => (
			<Suspense fallback={<SettingsPanelSkeleton />}>
				{visited.has('agents') ? (
					<SettingsAgentBehaviorPanel
						value={props.agentCustomization}
						onChange={props.onChangeAgentCustomization}
						workspaceOpen={props.workspaceOpen}
						modelEntries={props.modelEntries}
						modelProviders={props.modelProviders}
					/>
				) : null}
			</Suspense>
		),
		[
			visited,
			props.agentCustomization,
			props.onChangeAgentCustomization,
			props.workspaceOpen,
			props.modelEntries,
			props.modelProviders,
		],
	);
	const promptsBody = useMemo(
		() => (
			<Suspense fallback={<SettingsPanelSkeleton />}>
				{visited.has('prompts') ? <SettingsPromptPanelContainer shell={props.shell} /> : null}
			</Suspense>
		),
		[visited, props.shell],
	);
	const teamBody = useMemo(
		() => (
			<Suspense fallback={<SettingsPanelSkeleton />}>
				{visited.has('team') ? (
					<>
						<SettingsCollabShareCard threadId={props.threadId} />
						<SettingsTeamPanel
							value={props.teamSettings}
							onChange={props.onChangeTeamSettings}
							modelEntries={props.modelEntries}
							modelProviders={props.modelProviders}
						/>
					</>
				) : null}
			</Suspense>
		),
		[
			visited,
			props.threadId,
			props.teamSettings,
			props.onChangeTeamSettings,
			props.modelEntries,
			props.modelProviders,
		],
	);
	const botsBody = useMemo(
		() => (
			<Suspense fallback={<SettingsPanelSkeleton />}>
				{visited.has('bots') ? (
					<SettingsBotsPanel
						value={props.botIntegrations}
						onChange={props.onChangeBotIntegrations}
						modelEntries={props.modelEntries}
						shell={props.shell}
					/>
				) : null}
			</Suspense>
		),
		[
			visited,
			props.botIntegrations,
			props.onChangeBotIntegrations,
			props.modelEntries,
			props.shell,
		],
	);

	return (
		<SettingsTabPanel>
			<SettingsTabGroup
				tabs={tabs}
				order={SETTINGS_TAB_ORDER.agents}
				active={tab}
				onChange={handleTabChange}
				ariaLabel={t('settings.tabsAria')}
			/>
			<SettingsTabBody hidden={tab !== 'agents'}>{agentsBody}</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'prompts'}>{promptsBody}</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'team'}>{teamBody}</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'bots'}>{botsBody}</SettingsTabBody>
		</SettingsTabPanel>
	);
}
