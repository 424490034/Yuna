/**
 * 搜索聚合设置面板：搜索 / 内置浏览器 / 项目记忆 三 tab。
 */

import { Suspense, lazy, useCallback, useState } from 'react';
import type { AgentCustomization } from '../../../types/agentSettingsTypes';
import { useI18n } from '../../../i18n';
import { SettingsTabBody, SettingsTabGroup, type SettingsTabDefinition } from '../settingsTabGroup';
import { SettingsTabPanel } from '../settingsTabBar.styles';
import { SettingsPanelSkeleton } from '../SettingsPanelSkeleton';

const SettingsSearchPanel = lazy(() => import('../SettingsSearchPanel').then((m) => ({ default: m.SettingsSearchPanel })));
const SettingsBrowserPanel = lazy(() => import('../SettingsBrowserPanel').then((m) => ({ default: m.SettingsBrowserPanel })));
const SettingsIndexingPanel = lazy(() => import('../SettingsIndexingPanel').then((m) => ({ default: m.SettingsIndexingPanel })));

/** 搜索聚合面板 tab id */
export type SearchSettingsTabId = 'search' | 'browser' | 'indexing';

/** 面板入参（自 SettingsPage 透传） */
export interface SearchSettingsPanelProps {
	/** 初始 tab（旧导航重定向落点） */
	initialTab?: SearchSettingsTabId;
	/** 渲染进程 shell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 工作区是否打开 */
	workspaceOpen: boolean;
	/** 智能体配置（项目记忆索引开关存储域） */
	agentCustomization: AgentCustomization;
	/** 智能体配置变更 */
	onChangeAgentCustomization: (v: AgentCustomization) => void;
}

/**
 * 搜索聚合设置面板
 */
export function SearchSettingsPanel(props: SearchSettingsPanelProps) {
	const { t } = useI18n();
	const [tab, setTab] = useState<SearchSettingsTabId>(props.initialTab ?? 'search');

	/** 切换 tab */
	const handleTabChange = useCallback((next: SearchSettingsTabId) => {
		setTab(next);
	}, []);

	/** Tab 文案定义 */
	const tabs: SettingsTabDefinition<SearchSettingsTabId>[] = [
		{ id: 'search', label: t('settings.tab.search') },
		{ id: 'browser', label: t('settings.tab.browser') },
		{ id: 'indexing', label: t('settings.tab.indexing') },
	];

	return (
		<SettingsTabPanel>
			<SettingsTabGroup tabs={tabs} active={tab} onChange={handleTabChange} ariaLabel={t('settings.tabsAria')} />
			<SettingsTabBody hidden={tab !== 'search'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					<SettingsSearchPanel />
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'browser'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					<SettingsBrowserPanel shell={props.shell} />
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'indexing'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					<SettingsIndexingPanel
						shell={props.shell}
						workspaceOpen={props.workspaceOpen}
						agentCustomization={props.agentCustomization}
						onChangeAgentCustomization={props.onChangeAgentCustomization}
					/>
				</Suspense>
			</SettingsTabBody>
		</SettingsTabPanel>
	);
}
