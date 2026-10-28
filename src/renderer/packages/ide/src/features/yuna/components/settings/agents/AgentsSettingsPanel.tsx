/**
 * 智能体聚合设置面板：行为 / 提示词 / 团队 / 机器人 四 tab。
 */

import { Suspense, lazy, useCallback, useState } from 'react';
import type { AgentCustomization, TeamSettings } from '../../../types/agentSettingsTypes';
import type { BotIntegrationConfig } from '../../../types/botSettingsTypes';
import type { UserModelEntry, UserLlmProvider } from '../../../utils/modelCatalog';
import { useI18n } from '../../../i18n';
import { SettingsTabBody, SettingsTabGroup, type SettingsTabDefinition } from '../settingsTabGroup';
import { SettingsTabPanel } from '../settingsTabBar.styles';
import { SettingsPanelSkeleton } from '../SettingsPanelSkeleton';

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
}

/**
 * 智能体聚合设置面板
 */
export function AgentsSettingsPanel(props: AgentsSettingsPanelProps) {
	const { t } = useI18n();
	const [tab, setTab] = useState<AgentsSettingsTabId>(props.initialTab ?? 'agents');

	/** 切换 tab */
	const handleTabChange = useCallback((next: AgentsSettingsTabId) => {
		setTab(next);
	}, []);

	/** Tab 文案定义 */
	const tabs: SettingsTabDefinition<AgentsSettingsTabId>[] = [
		{ id: 'agents', label: t('settings.tab.agents') },
		{ id: 'prompts', label: t('settings.tab.prompts') },
		{ id: 'team', label: t('settings.tab.team') },
		{ id: 'bots', label: t('settings.tab.bots') },
	];

	return (
		<SettingsTabPanel>
			<SettingsTabGroup tabs={tabs} active={tab} onChange={handleTabChange} ariaLabel={t('settings.tabsAria')} />
			<SettingsTabBody hidden={tab !== 'agents'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					<SettingsAgentBehaviorPanel
						value={props.agentCustomization}
						onChange={props.onChangeAgentCustomization}
						shell={props.shell}
						workspaceOpen={props.workspaceOpen}
						modelEntries={props.modelEntries}
						modelProviders={props.modelProviders}
					/>
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'prompts'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					<SettingsPromptPanelContainer shell={props.shell} />
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'team'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					<SettingsTeamPanel
						value={props.teamSettings}
						onChange={props.onChangeTeamSettings}
						modelEntries={props.modelEntries}
						modelProviders={props.modelProviders}
					/>
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'bots'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					<SettingsBotsPanel
						value={props.botIntegrations}
						onChange={props.onChangeBotIntegrations}
						modelEntries={props.modelEntries}
						shell={props.shell}
					/>
				</Suspense>
			</SettingsTabBody>
		</SettingsTabPanel>
	);
}
