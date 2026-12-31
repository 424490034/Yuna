/**
 * 提供商卡片折叠头：展开箭头、图标、名称、迁移徽标与范式标签。
 */

import { useCallback } from 'react';
import { Switch } from 'antd';
import type { UserLlmProvider } from '../../../utils/modelCatalog';
import type { ProviderPoliciesSettings } from '../../../types/providerPolicyTypes';
import { useI18n } from '../../../i18n';
import { providerDisabledPolicyKeyOf } from '../../../utils/providerDisabledFilter';
import { getProviderIconUrl } from '../../../utils/providerIcons';
import { OPENCLAW_PROVIDER_ID_PREFIX } from './modelsPanel.helpers';
import { IconCopy } from './modelsPanel.icons';

/** 提供商折叠头入参 */
export interface ModelsProviderSummaryProps {
	/** 目标提供商 */
	provider: UserLlmProvider;
	/** 是否展开 */
	expanded: boolean;
	/** 折叠区 id（aria-controls） */
	bodyId: string;
	/** 是否平台托管 */
	isPlatformManaged: boolean;
	/** 平台账户 id → 厂商类型映射（图标解析用） */
	openclawAccountTypes: Map<string, string>;
	/** 展开/收起切换 */
	onToggleExpanded: (providerId: string) => void;
	/** 复制当前提供商 */
	onCopyProvider: (provider: UserLlmProvider) => void;
	/** provider 级策略（停用开关回显） */
	providerPolicies?: ProviderPoliciesSettings;
	/** 启用/停用切换（enabled=false 写停用原因，true 清除） */
	onToggleProviderEnabled?: (provider: UserLlmProvider, enabled: boolean) => void;
}

/**
 * 提供商折叠头
 */
export function ModelsProviderSummary(props: ModelsProviderSummaryProps) {
	const {
		provider,
		expanded,
		bodyId,
		isPlatformManaged,
		openclawAccountTypes,
		onToggleExpanded,
		onCopyProvider,
		providerPolicies,
		onToggleProviderEnabled,
	} = props;
	const { t } = useI18n();
	/** 平台账户 key（ocp- 前缀之后为账户 id） */
	const accountKey = provider.id.slice(OPENCLAW_PROVIDER_ID_PREFIX.length);
	// info 策略键：平台按账户 id、本地按 provider id（与策略表读写口径一致）
	const policyKey = providerDisabledPolicyKeyOf(provider);
	// info 当前是否停用（disabledReason 非空即停用）
	const isDisabled = (providerPolicies?.[policyKey]?.disabledReason ?? '').trim().length > 0;
	/** 开关切换：向上透传目标启用状态 */
	const handleToggleEnabled = useCallback(
		(enabled: boolean) => {
			onToggleProviderEnabled?.(provider, enabled);
		},
		[provider, onToggleProviderEnabled],
	);
	/** 开关无障碍文案（启用中提示停用，停用中提示启用） */
	const toggleLabel = isDisabled ? t('settings.providerToggle.enable') : t('settings.providerToggle.disable');

	return (
		<div className="ref-settings-provider-summary-row">
			<button
				type="button"
				className="ref-settings-provider-summary"
				aria-expanded={expanded}
				aria-controls={bodyId}
				onClick={() => onToggleExpanded(provider.id)}
			>
				<span className="ref-settings-provider-summary-chev" aria-hidden />
				{isPlatformManaged ? (
					<img
						className="ref-settings-ocp-icon"
						src={getProviderIconUrl(openclawAccountTypes.get(accountKey) ?? accountKey)}
						alt=""
					/>
				) : null}
				<span className={`ref-settings-provider-summary-text${isDisabled ? ' is-disabled' : ''}`}>
					{(provider.displayName ?? '').trim() || t('settings.providerUntitled')}
				</span>
				{provider.migratedToAccountId ? (
					<span className="ref-settings-default-pill">{t('settings.migratedBadge')}</span>
				) : null}
				{isDisabled ? <span className="ref-settings-disabled-pill">{t('settings.providerToggle.disabledBadge')}</span> : null}
				<span className="ref-settings-provider-summary-tag">{t(`settings.paradigm.${provider.paradigm}`)}</span>
			</button>
			<Switch
				size="small"
				className="ref-settings-provider-toggle"
				checked={!isDisabled}
				title={toggleLabel}
				aria-label={toggleLabel}
				onChange={handleToggleEnabled}
			/>
			<button
				type="button"
				className="ref-settings-provider-copy-btn"
				title={t('settings.providerCopy.action')}
				aria-label={t('settings.providerCopy.action')}
				onClick={() => onCopyProvider(provider)}
			>
				<IconCopy />
			</button>
		</div>
	);
}
