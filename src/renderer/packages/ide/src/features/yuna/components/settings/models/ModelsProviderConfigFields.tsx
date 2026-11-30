/**
 * 提供商配置字段组合：凭证 / 身份 / 代理 / 策略。
 * 抽屉与平台只读卡片共用同一套字段绑定。
 */

import type { UserLlmProvider } from '../../../utils/modelCatalog';
import type { ProviderIdentityPreset, ProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../../../../../../../shared/ide/proxySettings';
import type { ProviderPolicySetting } from '../../../types/providerPolicyTypes';
import { ModelsProviderCredsFields } from './ModelsProviderCredsFields';
import { ModelsProviderIdentityFields } from './ModelsProviderIdentityFields';
import { ModelsProviderPolicyFields } from './ModelsProviderPolicyFields';

/** 提供商配置字段组合入参 */
export interface ModelsProviderConfigFieldsProps {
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
}

/**
 * 提供商配置字段组合
 */
export function ModelsProviderConfigFields(props: ModelsProviderConfigFieldsProps) {
	const {
		provider,
		isPlatformManaged,
		identityPreset,
		globalProviderIdentity,
		identityOverrideSource,
		policy,
		proxyMode,
		providerProxyOverrideUrl,
		onPatchProvider,
		onPatchProviderIdentityOverride,
		onPatchProviderProxyOverride,
		onPolicyChange,
	} = props;

	return (
		<>
			<ModelsProviderCredsFields
				provider={provider}
				isPlatformManaged={isPlatformManaged}
				proxyMode={proxyMode}
				providerProxyOverrideUrl={providerProxyOverrideUrl}
				onPatchProvider={onPatchProvider}
				onPatchProviderProxyOverride={onPatchProviderProxyOverride}
			/>
			<ModelsProviderIdentityFields
				provider={provider}
				identityPreset={identityPreset}
				globalProviderIdentity={globalProviderIdentity}
				identityOverrideSource={identityOverrideSource}
				onPatchProviderIdentityOverride={onPatchProviderIdentityOverride}
			/>
			<ModelsProviderPolicyFields policy={policy} onChange={onPolicyChange} />
		</>
	);
}
