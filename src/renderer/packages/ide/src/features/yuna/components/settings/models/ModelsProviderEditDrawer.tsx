/**
 * 本地提供商配置抽屉：凭证 / 身份 / 代理 / 策略字段。
 * 字段仍绑定原 onChange，保留逐键落盘语义。
 */

import type { UserLlmProvider } from '../../../utils/modelCatalog';
import type { ProviderIdentityPreset, ProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../../../../../../../shared/ide/proxySettings';
import type { ProviderPolicySetting } from '../../../types/providerPolicyTypes';
import { useI18n } from '../../../i18n';
import { SettingsOverlayDrawer } from '../SettingsOverlayShells';
import { ModelsProviderConfigFields } from './ModelsProviderConfigFields';

/** 本地提供商配置抽屉入参 */
export interface ModelsProviderEditDrawerProps {
	/** 是否打开 */
	open: boolean;
	/** 目标提供商 */
	provider: UserLlmProvider;
	/** 是否平台托管（只读凭证） */
	isPlatformManaged: boolean;
	/** 当前身份预设 */
	identityPreset: ProviderIdentityPreset;
	/** 全局身份设置 */
	globalProviderIdentity: ProviderIdentitySettings;
	/** 身份解析取值源 */
	identityOverrideSource?: ProviderIdentitySettings;
	/** 当前策略 */
	policy?: ProviderPolicySetting;
	/** 代理覆盖模式 */
	proxyMode: ProviderProxyOverride['mode'];
	/** 代理自定义地址读取 */
	providerProxyOverrideUrl: (provider: UserLlmProvider) => string;
	/** 提供商补丁 */
	onPatchProvider: (id: string, patch: Partial<UserLlmProvider>) => void;
	/** 身份覆盖写入 */
	onPatchProviderIdentityOverride: (providerId: string, patch: Partial<ProviderIdentitySettings>) => void;
	/** 代理覆盖写入 */
	onPatchProviderProxyOverride: (providerId: string, patch: Partial<ProviderProxyOverride>) => void;
	/** 策略变更 */
	onPolicyChange: (next: ProviderPolicySetting) => void;
	/** 关闭抽屉 */
	onClose: () => void;
}

/**
 * 本地提供商配置抽屉
 */
export function ModelsProviderEditDrawer(props: ModelsProviderEditDrawerProps) {
	const { open, provider, onClose, ...configProps } = props;
	const { t } = useI18n();

	/** 提供商展示名（空值回退未命名文案） */
	const providerName = (provider.displayName ?? '').trim() || t('settings.providerUntitled');

	return (
		<SettingsOverlayDrawer
			open={open}
			onClose={onClose}
			title={`${providerName} · ${t('settings.openclawEditBtn')}`}
			width={520}
			rootClassName="ref-models-provider-drawer"
		>
			<ModelsProviderConfigFields provider={provider} {...configProps} />
		</SettingsOverlayDrawer>
	);
}
