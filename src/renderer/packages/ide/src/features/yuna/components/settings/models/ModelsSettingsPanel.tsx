/**
 * 模型聚合设置面板：模型与供应商 / 计划与用量 双 tab。
 */

import { useState } from 'react';
import type { UserLlmProvider, UserModelEntry } from '../../../utils/modelCatalog';
import type { ProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../../../../../../../shared/ide/proxySettings';
import { Suspense, lazy } from 'react';
import { useI18n } from '../../../i18n';
import { SettingsTabBody, SettingsTabGroup, type SettingsTabDefinition } from '../settingsTabGroup';
import { SettingsTabPanel } from '../settingsTabBar.styles';
import { SettingsPanelSkeleton } from '../SettingsPanelSkeleton';
import { ModelsPanelContent } from './ModelsPanelContent';

const SettingsUsageStatsPanel = lazy(() =>
	import('../SettingsUsageStatsPanel').then((m) => ({ default: m.SettingsUsageStatsPanel })),
);
const ModelPricingContent = lazy(() =>
	import('./ModelPricingContent').then((m) => ({ default: m.ModelPricingContent })),
);

/** 模型聚合面板 tab id */
export type ModelsSettingsTabId = 'models' | 'modelPricing' | 'plan';

/** 面板入参（自 SettingsPage 透传） */
export interface ModelsSettingsPanelProps {
	/** 初始 tab（旧导航重定向落点） */
	initialTab?: ModelsSettingsTabId;
	/** 渲染进程 shell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 当前会话 id（用量面板会话级缓存指标） */
	threadId?: string | null;
	/** 当前语言 */
	locale: 'en' | 'zh-CN';
	/** 当前默认模型 id */
	defaultModel: string;
	/** 本地提供商列表 */
	modelProviders: UserLlmProvider[];
	/** 模型条目列表 */
	modelEntries: UserModelEntry[];
	/** 全局身份设置 */
	providerIdentity: ProviderIdentitySettings;
	/** 平台提供商身份覆盖层 */
	providerIdentityOverrides?: Record<string, ProviderIdentitySettings>;
	/** 平台提供商代理覆盖层 */
	providerProxyOverrides?: Record<string, ProviderProxyOverride>;
	/** 提供商列表写回 */
	onChangeModelProviders: (providers: UserLlmProvider[]) => void;
	/** 模型条目写回 */
	onChangeModelEntries: (entries: UserModelEntry[]) => void;
	/** 默认模型写回 */
	onPickDefaultModel: (id: string) => void;
	/** 平台身份覆盖写入 */
	onChangeProviderIdentityOverride?: (providerId: string, next: ProviderIdentitySettings | undefined) => void;
	/** 平台代理覆盖写入 */
	onChangeProviderProxyOverride?: (providerId: string, next: ProviderProxyOverride | undefined) => void;
	/** 短暂 toast 提示 */
	showTransientToast?: (ok: boolean, text: string, durationMs?: number) => void;
}

/**
 * 模型聚合设置面板
 */
export function ModelsSettingsPanel(props: ModelsSettingsPanelProps) {
	const { t } = useI18n();
	const [tab, setTab] = useState<ModelsSettingsTabId>(props.initialTab ?? 'models');

	/** Tab 文案定义 */
	const tabs: SettingsTabDefinition<ModelsSettingsTabId>[] = [
		{ id: 'models', label: t('settings.tab.models') },
		{ id: 'modelPricing', label: t('settings.tab.modelPricing') },
		{ id: 'plan', label: t('settings.tab.plan') },
	];

	return (
		<SettingsTabPanel>
			<SettingsTabGroup tabs={tabs} active={tab} onChange={setTab} ariaLabel={t('settings.tabsAria')} />
			<SettingsTabBody hidden={tab !== 'models'}>
				<ModelsPanelContent
					shell={props.shell}
					locale={props.locale}
					defaultModel={props.defaultModel}
					modelProviders={props.modelProviders}
					modelEntries={props.modelEntries}
					providerIdentity={props.providerIdentity}
					providerIdentityOverrides={props.providerIdentityOverrides}
					providerProxyOverrides={props.providerProxyOverrides}
					onChangeModelProviders={props.onChangeModelProviders}
					onChangeModelEntries={props.onChangeModelEntries}
					onPickDefaultModel={props.onPickDefaultModel}
					onChangeProviderIdentityOverride={props.onChangeProviderIdentityOverride}
					onChangeProviderProxyOverride={props.onChangeProviderProxyOverride}
					showTransientToast={props.showTransientToast}
				/>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'modelPricing'}>
			<Suspense fallback={<SettingsPanelSkeleton />}>
				<ModelPricingContent
					modelProviders={props.modelProviders}
					modelEntries={props.modelEntries}
				/>
			</Suspense>
		</SettingsTabBody>
		<SettingsTabBody hidden={tab !== 'plan'}>
				<Suspense fallback={<SettingsPanelSkeleton />}>
					<SettingsUsageStatsPanel
						shell={props.shell}
						threadId={props.threadId}
						modelEntries={props.modelEntries}
						modelProviders={props.modelProviders}
					/>
				</Suspense>
			</SettingsTabBody>
		</SettingsTabPanel>
	);
}
