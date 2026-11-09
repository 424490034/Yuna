/**
 * 工具聚合设置面板：内置工具 / 编码 CLI / 语言服务器 / 调试适配器 / 本地模块 / 转换内核 六 tab。
 */

import { Suspense, lazy, useCallback, useMemo, useState } from 'react';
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
const LocalModelsPanel = lazy(() =>
	import('./LocalModelsPanel').then((m) => ({ default: m.LocalModelsPanel })),
);
const FileeSettingsPanel = lazy(() =>
	import('./filee/FileeSettingsPanel').then((m) => ({ default: m.FileeSettingsPanel })),
);

/** 工具聚合面板 tab id */
export type ToolsSettingsTabId =
	| 'builtinTools'
	| 'codeCli'
	| 'languageServers'
	| 'debugAdapters'
	| 'localModels'
	| 'fileeEngine';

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
	// info 默认落到「内置工具」，避免打开设置即加载编码 CLI 重面板
	const initialTab = props.initialTab ?? 'builtinTools';
	const [tab, setTab] = useState<ToolsSettingsTabId>(initialTab);
	// info 已访问过的 tab：首次访问才挂载，之后保持挂载以保留面板状态
	const [visited, setVisited] = useState<ReadonlySet<ToolsSettingsTabId>>(() => new Set([initialTab]));

	/** 切换 tab（首次访问登记以便按需挂载） */
	const handleTabChange = useCallback((next: ToolsSettingsTabId) => {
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

	/** Tab 文案定义（内置工具置首） */
	const tabs = useMemo<SettingsTabDefinition<ToolsSettingsTabId>[]>(
		() => [
			{ id: 'builtinTools', label: t('settings.tab.builtinTools') },
			{ id: 'codeCli', label: t('settings.tab.codeCli') },
			{ id: 'languageServers', label: t('settings.tab.languageServers') },
			{ id: 'debugAdapters', label: t('settings.tab.debugAdapters') },
			{ id: 'localModels', label: t('settings.tab.localModels') },
			{ id: 'fileeEngine', label: t('settings.tab.fileeEngine') },
		],
		[t],
	);

	return (
		<SettingsTabPanel>
			<SettingsTabGroup tabs={tabs} active={tab} onChange={handleTabChange} ariaLabel={t('settings.tabsAria')} />
			<SettingsTabBody hidden={tab !== 'builtinTools'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					{visited.has('builtinTools') ? <BuiltinToolsPanel /> : null}
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'codeCli'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					{visited.has('codeCli') ? <SettingsCodeCliPanel /> : null}
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'languageServers'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					{visited.has('languageServers') ? <SettingsLanguageServersPanel shell={props.shell} /> : null}
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'debugAdapters'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					{visited.has('debugAdapters') ? <SettingsDebugAdaptersPanel shell={props.shell} /> : null}
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'localModels'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					{visited.has('localModels') ? <LocalModelsPanel shell={props.shell} /> : null}
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'fileeEngine'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					{visited.has('fileeEngine') ? <FileeSettingsPanel active={tab === 'fileeEngine'} /> : null}
				</Suspense>
			</SettingsTabBody>
		</SettingsTabPanel>
	);
}
