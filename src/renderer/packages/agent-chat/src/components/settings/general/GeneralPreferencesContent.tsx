/**
 * 通用页「偏好设置」tab 内容：语言 / 偏好 / 身份 / 代理 / 辅助角色模型。
 * 语音合成/识别已迁至 外部调用 设置页（TTS/STT tab）。
 */

import { useCallback } from 'react';
import type { DownloadProxySettings, GlobalProxySettings } from '../../../vendor/shared/ide/proxySettings';
import type { AppLocale } from '../../../i18n';
import { useI18n } from '../../../i18n';
import type { RoleModelSettings } from '../../../types/agentSettingsTypes';
import type { ProviderPoliciesSettings } from '../../../types/providerPolicyTypes';
import type { UserModelEntry, UserLlmProvider } from '../../../utils/modelCatalog';
import type { ProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import type { StartupWindowPreference } from '../../../utils/preferencesSettings';
import { VoidSelect } from '../../common/VoidSelect';
import { SettingsPreferencesSection } from '../SettingsPreferencesSection';
import { SettingsRoleModelsPanel } from '../SettingsRoleModelsPanel';
import { GeneralDownloadProxySection } from './GeneralDownloadProxySection';
import { GeneralIdentitySection } from './GeneralIdentitySection';
import { GeneralProxySection } from './GeneralProxySection';

/** 偏好设置 tab 内容入参 */
export interface GeneralPreferencesContentProps {
	/** 渲染进程 shell（语音朗读落盘用） */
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
	/** 模型条目（角色模型下拉数据源） */
	modelEntries: UserModelEntry[];
	/** 提供商列表（角色模型下拉数据源） */
	modelProviders: UserLlmProvider[];
	/** provider 级策略（停用提供商的模型从角色模型候选剔除） */
	providerPolicies?: ProviderPoliciesSettings;
}

/**
 * 通用页「偏好设置」tab 内容
 */
export function GeneralPreferencesContent(props: GeneralPreferencesContentProps) {
	const { t, locale, setLocale } = useI18n();

	/** 语言切换（持久化由父级处理） */
	const handleLocaleChange = useCallback(
		(next: string) => {
			const v = next === 'en' ? 'en' : 'zh-CN';
			setLocale(v);
			props.onPersistLanguage?.(v);
		},
		[setLocale, props],
	);

	return (
		<div className="ref-settings-panel">
			<p className="ref-settings-lead">
				{t('settings.general.lead1')}
				<strong>{t('settings.general.leadBold1')}</strong>
				{t('settings.general.lead2')}
				<strong>{t('settings.general.leadBold2')}</strong>
				{t('settings.general.lead3')}
			</p>
			<div className="ref-settings-field ref-settings-field--language">
				<span>{t('settings.language')}</span>
				<p className="ref-settings-proxy-hint">{t('settings.languageHint')}</p>
				<VoidSelect
					ariaLabel={t('settings.language')}
					value={locale}
					onChange={handleLocaleChange}
					options={[
						{ value: 'zh-CN', label: t('settings.languageZh') },
						{ value: 'en', label: t('settings.languageEn') },
					]}
				/>
			</div>

			<SettingsPreferencesSection
				value={props.startupWindowPreference}
				onChange={props.onChangeStartupWindowPreference}
				chatAutoScrollEnabled={props.chatAutoScrollEnabled}
				onChangeChatAutoScrollEnabled={props.onChangeChatAutoScrollEnabled}
			/>

			<GeneralIdentitySection providerIdentity={props.providerIdentity} onChange={props.onChangeProviderIdentity} />

			<GeneralProxySection value={props.globalProxy} onChange={props.onChangeGlobalProxy} />

			<GeneralDownloadProxySection value={props.downloadProxy} onChange={props.onChangeDownloadProxy} />

			<SettingsRoleModelsPanel
				value={props.roleModelSettings}
				onChange={props.onChangeRoleModelSettings}
				modelEntries={props.modelEntries}
				modelProviders={props.modelProviders}
				providerPolicies={props.providerPolicies}
			/>
		</div>
	);
}
