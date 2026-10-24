// info 通用面板「偏好设置」区块：默认启动窗口（下拉三选），后续偏好项按区块内追加扩展

import { useCallback } from 'react';

import { useI18n } from '../../i18n/I18nContext';
import { VoidSelect } from '../common/VoidSelect';
import type { StartupWindowPreference } from '../../utils/preferencesSettings';

/** 面板属性 */
interface Props {
	/** 当前默认启动窗口偏好 */
	value: StartupWindowPreference;
	/** 偏好变更回调 */
	onChange: (next: StartupWindowPreference) => void;
}

/** 通用面板「偏好设置」区块 */
export function SettingsPreferencesSection({ value, onChange }: Props) {
	const { t } = useI18n();

	/** 切换默认启动窗口偏好 */
	const handleStartupWindowChange = useCallback(
		(next: string) => {
			onChange(next === 'agent' || next === 'editor' ? next : 'system');
		},
		[onChange],
	);

	return (
		<section className="ref-settings-section">
			<h2 className="ref-settings-subhead">{t('settings.general.preferencesTitle')}</h2>
			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-title">{t('settings.general.preferencesTitle')}</div>
				<p className="ref-settings-agent-card-desc">
					{t('settings.general.preferencesLead')}
				</p>

				<div className="ref-settings-field ref-settings-field--card-lead">
					<span>{t('settings.general.startupWindow')}</span>
					<p className="ref-settings-proxy-hint">{t('settings.general.startupWindowHint')}</p>
					<VoidSelect
						ariaLabel={t('settings.general.startupWindow')}
						value={value}
						onChange={handleStartupWindowChange}
						options={[
							{ value: 'system', label: t('settings.general.startupWindowSystem') },
							{ value: 'agent', label: t('settings.general.startupWindowAgent') },
							{ value: 'editor', label: t('settings.general.startupWindowEditor') },
						]}
					/>
				</div>
			</div>
		</section>
	);
}
