/**
 * 工具聚合设置面板：编码 CLI / 语言服务器 / 调试适配器 / 内置工具 四 tab。
 */

import { Suspense, lazy, useCallback, useState } from 'react';
import { useI18n } from '../../../i18n';
import { SettingsTabBody, SettingsTabGroup, type SettingsTabDefinition } from '../settingsTabGroup';
import { SettingsTabPanel } from '../settingsTabBar.styles';
import { SettingsPanelSkeleton } from '../SettingsPanelSkeleton';

const SettingsCodeCliPanel = lazy(() =>
	import('../codeCli/SettingsCodeCliPanel').then((m) => ({ default: m.SettingsCodeCliPanel })),
);
const SettingsLanguageServersPanel = lazy(() =>
	import('../SettingsLanguageServersPanel').then((m) => ({ default: m.SettingsLanguageServersPanel })),
);
const BuiltinToolsPanel = lazy(() =>
	import('./BuiltinToolsPanel').then((m) => ({ default: m.BuiltinToolsPanel })),
);
const SettingsDebugAdaptersPanel = lazy(() =>
	import('./SettingsDebugAdaptersPanel').then((m) => ({ default: m.SettingsDebugAdaptersPanel })),
);

/** 工具聚合面板 tab id */
export type ToolsSettingsTabId = 'codeCli' | 'languageServers' | 'debugAdapters' | 'builtinTools';

/** 面板入参（自 SettingsPage 透传） */
export interface ToolsSettingsPanelProps {
	/** 初始 tab（旧导航重定向落点） */
	initialTab?: ToolsSettingsTabId;
	/** 渲染进程 shell */
	shell: NonNullable<Window['yunaShell']> | null;
}

/**
 * 工具聚合设置面板
 */
export function ToolsSettingsPanel(props: ToolsSettingsPanelProps) {
	const { t } = useI18n();
	const [tab, setTab] = useState<ToolsSettingsTabId>(props.initialTab ?? 'codeCli');

	/** 切换 tab */
	const handleTabChange = useCallback((next: ToolsSettingsTabId) => {
		setTab(next);
	}, []);

	/** Tab 文案定义 */
	const tabs: SettingsTabDefinition<ToolsSettingsTabId>[] = [
		{ id: 'codeCli', label: t('settings.tab.codeCli') },
		{ id: 'languageServers', label: t('settings.tab.languageServers') },
		{ id: 'debugAdapters', label: t('settings.tab.debugAdapters') },
		{ id: 'builtinTools', label: t('settings.tab.builtinTools') },
	];

	return (
		<SettingsTabPanel>
			<SettingsTabGroup tabs={tabs} active={tab} onChange={handleTabChange} ariaLabel={t('settings.tabsAria')} />
			<SettingsTabBody hidden={tab !== 'codeCli'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					<SettingsCodeCliPanel />
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'languageServers'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					<SettingsLanguageServersPanel shell={props.shell} />
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'debugAdapters'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					<SettingsDebugAdaptersPanel shell={props.shell} />
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'builtinTools'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					<BuiltinToolsPanel />
				</Suspense>
			</SettingsTabBody>
		</SettingsTabPanel>
	);
}
