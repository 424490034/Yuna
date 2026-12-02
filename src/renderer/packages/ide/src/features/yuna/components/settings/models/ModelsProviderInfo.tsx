/**
 * 提供商只读信息区：展开卡片后以纯文字展示当前配置字段（Base URL / 凭证 / 代理 / 身份等）。
 * 编辑统一走弹层（平台账户表单或本地配置抽屉），此处不提供任何输入控件。
 */

import type { UserLlmProvider } from '../../../utils/modelCatalog';
import type { OpenClawAccountItem } from '../../../hooks/useOpenClawAccounts';
import type { ProviderIdentityPreset } from '../../../utils/providerIdentitySettings';
import type { ProviderPolicySetting } from '../../../types/providerPolicyTypes';
import type { ProviderProxyOverride } from '../../../../../../../../../shared/ide/proxySettings';
import { useI18n } from '../../../i18n';

/** 只读信息区入参 */
export interface ModelsProviderInfoProps {
	/** 目标提供商 */
	provider: UserLlmProvider;
	/** 是否平台托管 */
	isPlatformManaged: boolean;
	/** 平台账户原始数据（凭证掩码 / 多模态开关 / 协议） */
	platformAccount?: OpenClawAccountItem;
	/** 代理覆盖模式 */
	proxyMode: ProviderProxyOverride['mode'];
	/** 代理自定义地址 */
	proxyUrl: string;
	/** 当前身份预设（inherit 表示跟随全局） */
	identityPreset: ProviderIdentityPreset;
	/** 当前策略（停用原因 / 登录风险，缺省未配置） */
	policy?: ProviderPolicySetting;
}

/**
 * 提供商只读信息区
 */
export function ModelsProviderInfo(props: ModelsProviderInfoProps) {
	const { provider, isPlatformManaged, platformAccount, proxyMode, proxyUrl, identityPreset, policy } = props;
	const { t } = useI18n();

	/** 凭证展示文案：平台优先账户掩码，本地按是否填写密钥判断 */
	const keyText = isPlatformManaged
		? platformAccount?.keyMasked || (platformAccount?.hasKey ? t('settings.providerInfoKeySet') : t('settings.providerInfoKeyNone'))
		: provider.apiKey
			? t('settings.providerInfoKeySet')
			: t('settings.providerInfoKeyNone');

	/** 代理展示文案：按覆盖模式映射 */
	const proxyText =
		proxyMode === 'none'
			? t('settings.providerProxyNone')
			: proxyMode === 'custom'
				? `${t('settings.providerProxyCustom')}${proxyUrl.trim() ? `：${proxyUrl.trim()}` : ''}`
				: t('settings.providerProxyInherit');

	/** 身份预设展示文案 */
	const identityText =
		identityPreset === 'inherit'
			? t('settings.providerIdentityInherit')
			: identityPreset === 'yuna-default'
				? t('settings.general.identityPreset.yuna')
				: identityPreset === 'claude-code'
					? t('settings.general.identityPreset.claudeCode')
					: identityPreset === 'codex'
						? t('settings.general.identityPreset.codex')
						: identityPreset === 'antigravity'
							? t('settings.general.identityPreset.antigravity')
							: identityPreset === 'opencode'
								? t('settings.general.identityPreset.opencode')
								: t('settings.general.identityPreset.custom');

	/** 多模态展示文案（仅平台账户展示该行） */
	const visionText = platformAccount?.metadata?.enableVision === true ? t('settings.providerInfoOn') : t('settings.providerInfoOff');

	return (
		<div className="ref-settings-provider-info">
			<div className="ref-settings-provider-info-row">
				<span className="ref-settings-provider-info-label">{t('settings.providerApiKey')}</span>
				<span className="ref-settings-provider-info-value">{keyText}</span>
			</div>
			{provider.baseURL ? (
				<div className="ref-settings-provider-info-row">
					<span className="ref-settings-provider-info-label">{t('settings.providerBaseUrl')}</span>
					<span className="ref-settings-provider-info-value">{provider.baseURL}</span>
				</div>
			) : null}
			{isPlatformManaged && platformAccount?.apiProtocol ? (
				<div className="ref-settings-provider-info-row">
					<span className="ref-settings-provider-info-label">{t('settings.openclawFormProtocol')}</span>
					<span className="ref-settings-provider-info-value">{platformAccount.apiProtocol}</span>
				</div>
			) : null}
			<div className="ref-settings-provider-info-row">
				<span className="ref-settings-provider-info-label">{t('settings.providerProxy')}</span>
				<span className="ref-settings-provider-info-value">{proxyText}</span>
			</div>
			<div className="ref-settings-provider-info-row">
				<span className="ref-settings-provider-info-label">{t('settings.providerIdentity')}</span>
				<span className="ref-settings-provider-info-value">{identityText}</span>
			</div>
			{isPlatformManaged ? (
				<div className="ref-settings-provider-info-row">
					<span className="ref-settings-provider-info-label">{t('settings.openclawFormVision')}</span>
					<span className="ref-settings-provider-info-value">{visionText}</span>
				</div>
			) : null}
			{policy?.disabledReason ? (
				<div className="ref-settings-provider-info-row">
					<span className="ref-settings-provider-info-label">{t('settings.providerDisabledReason')}</span>
					<span className="ref-settings-provider-info-value">{policy.disabledReason}</span>
				</div>
			) : null}
			{policy?.loginWarning ? (
				<div className="ref-settings-provider-info-row">
					<span className="ref-settings-provider-info-label">{t('settings.providerLoginWarning')}</span>
					<span className="ref-settings-provider-info-value">{policy.loginWarning}</span>
				</div>
			) : null}
		</div>
	);
}
