/**
 * 提供商策略字段：停用原因与登录风险提示。
 * 两个字段均缺省为空（= 不启用该策略），非空即生效。
 */

import { useCallback } from 'react';
import type { ProviderPolicySetting } from '../../../types/providerPolicyTypes';
import { useI18n } from '../../../i18n';

interface ModelsProviderPolicyFieldsProps {
	/** 当前策略（缺省表示未配置） */
	policy?: ProviderPolicySetting;
	/** 策略变更（空字段会被上层剔除） */
	onChange: (next: ProviderPolicySetting) => void;
}

/**
 * 提供商策略字段
 */
export function ModelsProviderPolicyFields(props: ModelsProviderPolicyFieldsProps) {
	const { policy, onChange } = props;
	const { t } = useI18n();

	/** 停用原因变更 */
	const handleDisabledReasonChange = useCallback(
		(event: React.ChangeEvent<HTMLInputElement>) => {
			onChange({
				...policy,
				disabledReason: event.target.value,
			});
		},
		[onChange, policy],
	);

	/** 登录风险文案变更 */
	const handleLoginWarningChange = useCallback(
		(event: React.ChangeEvent<HTMLInputElement>) => {
			onChange({
				...policy,
				loginWarning: event.target.value,
			});
		},
		[onChange, policy],
	);

	return (
		<div className="ref-settings-provider-creds">
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('settings.providerDisabledReason')}</span>
				<p className="ref-settings-proxy-hint ref-settings-field-footnote">
					{t('settings.providerDisabledReasonHint')}
				</p>
				<input
					value={policy?.disabledReason ?? ''}
					onChange={handleDisabledReasonChange}
					placeholder={t('settings.providerDisabledReasonPh')}
					autoComplete="off"
				/>
			</label>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('settings.providerLoginWarning')}</span>
				<p className="ref-settings-proxy-hint ref-settings-field-footnote">
					{t('settings.providerLoginWarningHint')}
				</p>
				<input
					value={policy?.loginWarning ?? ''}
					onChange={handleLoginWarningChange}
					placeholder={t('settings.providerLoginWarningPh')}
					autoComplete="off"
				/>
			</label>
		</div>
	);
}
