/**
 * 通用聚合设置面板：偏好设置 / 外观 / 编辑器 / 自动更新 四 tab。
 */

import { Suspense, lazy, useCallback, useState } from 'react';
import type { DownloadProxySettings, GlobalProxySettings } from '../../../vendor/shared/ide/proxySettings';
import type { AppColorMode, ThemeTransitionOrigin } from '../../../utils/colorMode';
import type { AppAppearanceSettings } from '../../../utils/appearanceSettings';
import type { AppLocale } from '../../../i18n';
import type { RoleModelSettings } from '../../../types/agentSettingsTypes';
import type { ProviderPoliciesSettings } from '../../../types/providerPolicyTypes';
import type { UserModelEntry, UserLlmProvider } from '../../../utils/modelCatalog';
import type { ProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import type { StartupWindowPreference } from '../../../utils/preferencesSettings';
import type { EditorSettings } from '../../editor/EditorSettingsPanel';
import { useI18n } from '../../../i18n';
import { SettingsTabBody, SettingsTabGroup, type SettingsTabDefinition } from '../settingsTabGroup';
import { SETTINGS_TAB_ORDER } from '../settingsSectionOrder';
import { SettingsTabPanel } from '../settingsTabBar.styles';
import { SettingsPanelSkeleton } from '../SettingsPanelSkeleton';
import { GeneralPreferencesContent } from './GeneralPreferencesContent';

const SettingsAppearancePanel = lazy(() =>
	import('../SettingsAppearancePanel').then((m) => ({ default: m.SettingsAppearancePanel })),
);
const EditorSettingsPanel = lazy(() =>
	import('../../editor/EditorSettingsPanel').then((m) => ({ default: m.EditorSettingsPanel })),
);
const SettingsAutoUpdatePanel = lazy(() =>
	import('../SettingsAutoUpdatePanel').then((m) => ({ default: m.SettingsAutoUpdatePanel })),
);

/** 通用聚合面板 tab id */
export type GeneralSettingsTabId = 'preferences' | 'appearance' | 'editor' | 'autoUpdate';

/** 面板入参（自 SettingsPage 透传） */
export interface GeneralSettingsPanelProps {
	/** 初始 tab（旧导航重定向落点） */
	initialTab?: GeneralSettingsTabId;
	/** 渲染进程 shell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 当前语言 */
	locale: AppLocale;
	/** 语言切换 */
	setLocale: (locale: AppLocale) => void;
	/** 语言切换后立即持久化 */
	onPersistLanguage?: (locale: AppLocale) => void;
	/** 默认启动窗口偏好 */
	startupWindowPreference: StartupWindowPreference;
	/** 默认启动窗口偏好变更 */
	onChangeStartupWindowPreference: (next: StartupWindowPreference) => void;
	/** 会话自动滚动开关 */
	chatAutoScrollEnabled: boolean;
	/** 会话自动滚动开关变更 */
	onChangeChatAutoScrollEnabled: (next: boolean) => void;
	/** 全局身份设置 */
	providerIdentity: ProviderIdentitySettings;
	/** 身份设置变更 */
	onChangeProviderIdentity: (next: ProviderIdentitySettings) => void;
	/** 全局代理设置 */
	globalProxy: GlobalProxySettings;
	/** 代理设置变更 */
	onChangeGlobalProxy: (next: GlobalProxySettings) => void;
	/** 本地下载代理设置 */
	downloadProxy: DownloadProxySettings;
	/** 本地下载代理设置变更 */
	onChangeDownloadProxy: (next: DownloadProxySettings) => void;
	/** 辅助角色模型设置 */
	roleModelSettings: RoleModelSettings;
	/** 角色模型设置变更 */
	onChangeRoleModelSettings: (v: RoleModelSettings) => void;
	/** 模型条目 */
	modelEntries: UserModelEntry[];
	/** 提供商列表 */
	modelProviders: UserLlmProvider[];
	/** provider 级策略（停用提供商的模型从角色模型候选剔除） */
	providerPolicies?: ProviderPoliciesSettings;
	/** 配色模式 */
	colorMode: AppColorMode;
	/** 配色模式变更 */
	onChangeColorMode: (next: AppColorMode, origin?: ThemeTransitionOrigin) => void | Promise<void>;
	/** 当前有效亮/暗 */
	effectiveColorScheme: 'light' | 'dark';
	/** 外观设置 */
	appearanceSettings: AppAppearanceSettings;
	/** 外观设置变更 */
	onChangeAppearanceSettings: (next: AppAppearanceSettings) => void | Promise<void>;
	/** 编辑器设置 */
	editorSettings: EditorSettings;
	/** 编辑器设置变更 */
	onChangeEditorSettings: (v: EditorSettings) => void;
}

/**
 * 通用聚合设置面板
 */
export function GeneralSettingsPanel(props: GeneralSettingsPanelProps) {
	const { t } = useI18n();
	const initialTab = props.initialTab ?? 'preferences';
	const [tab, setTab] = useState<GeneralSettingsTabId>(initialTab);
	// info 已访问 tab 集合：首次访问才挂载，避免打开通用设置即执行全部子面板的挂载副作用
	const [visited, setVisited] = useState<ReadonlySet<GeneralSettingsTabId>>(() => new Set([initialTab]));

	/** 切换 tab（登记首次访问） */
	const handleTabChange = useCallback((next: GeneralSettingsTabId) => {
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
	const tabs: SettingsTabDefinition<GeneralSettingsTabId>[] = [
		{ id: 'preferences', label: t('settings.tab.preferences') },
		{ id: 'appearance', label: t('settings.tab.appearance') },
		{ id: 'editor', label: t('settings.tab.editor') },
		{ id: 'autoUpdate', label: t('settings.tab.autoUpdate') },
	];

	return (
		<SettingsTabPanel>
			<SettingsTabGroup
				tabs={tabs}
				order={SETTINGS_TAB_ORDER.general}
				active={tab}
				onChange={handleTabChange}
				ariaLabel={t('settings.tabsAria')}
			/>
			<SettingsTabBody hidden={tab !== 'preferences'}>
				{visited.has('preferences') ? <GeneralPreferencesContent
					shell={props.shell}
					locale={props.locale}
					setLocale={props.setLocale}
					onPersistLanguage={props.onPersistLanguage}
					startupWindowPreference={props.startupWindowPreference}
					onChangeStartupWindowPreference={props.onChangeStartupWindowPreference}
					chatAutoScrollEnabled={props.chatAutoScrollEnabled}
					onChangeChatAutoScrollEnabled={props.onChangeChatAutoScrollEnabled}
					providerIdentity={props.providerIdentity}
					onChangeProviderIdentity={props.onChangeProviderIdentity}
					globalProxy={props.globalProxy}
					onChangeGlobalProxy={props.onChangeGlobalProxy}
					downloadProxy={props.downloadProxy}
					onChangeDownloadProxy={props.onChangeDownloadProxy}
					roleModelSettings={props.roleModelSettings}
					onChangeRoleModelSettings={props.onChangeRoleModelSettings}
					modelEntries={props.modelEntries}
					modelProviders={props.modelProviders}
					providerPolicies={props.providerPolicies}
				/> : null}
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'appearance'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					{visited.has('appearance') ? <SettingsAppearancePanel
						value={props.colorMode}
						onChange={props.onChangeColorMode}
						effectiveColorScheme={props.effectiveColorScheme}
						appearance={props.appearanceSettings}
						onChangeAppearance={props.onChangeAppearanceSettings}
						shell={props.shell}
					/> : null}
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'editor'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					{visited.has('editor') ? (
						<EditorSettingsPanel value={props.editorSettings} onChange={props.onChangeEditorSettings} />
					) : null}
				</Suspense>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'autoUpdate'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					{visited.has('autoUpdate') ? <SettingsAutoUpdatePanel shell={props.shell} /> : null}
				</Suspense>
			</SettingsTabBody>
		</SettingsTabPanel>
	);
}
