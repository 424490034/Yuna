// info 通用面板能力分组：浏览器引擎选择 + 电脑操作开关
// info 视觉沿用既有设计语言（分段控件取值镜像浏览器设置面板）

import { useCallback } from 'react';

import type {
	BrowserEngineMode,
	CapabilitySettings,
} from '../../../../../../../../shared/ide/capabilitySettings';
import { useI18n } from '../../i18n/I18nContext';

/** 面板属性 */
interface Props {
	/** 当前能力设置 */
	value: CapabilitySettings;
	/** 变更回调 */
	onChange: (next: CapabilitySettings) => void;
}

/** 通用面板能力分组 */
export function SettingsCapabilityPanel({ value, onChange }: Props) {
	const { t } = useI18n();

	/** 切换浏览器引擎 */
	const handleEngineChange = useCallback(
		(mode: BrowserEngineMode) => {
			onChange({ ...value, browserEngine: mode });
		},
		[onChange, value],
	);

	/** 切换电脑操作开关 */
	const handleComputerToggle = useCallback(() => {
		onChange({ ...value, computerEnabled: !value.computerEnabled });
	}, [onChange, value]);

	return (
		<div className="ref-settings-panel">
			<div className="ref-settings-field ref-settings-field--toggle">
				<span>{t('settings.general.browserEngine')}</span>
				<div
					className="ref-settings-segmented"
					role="radiogroup"
					aria-label={t('settings.general.browserEngine')}
				>
					<button
						type="button"
						role="radio"
						aria-checked={value.browserEngine === 'builtin'}
						className={`ref-settings-segment ${
							value.browserEngine === 'builtin' ? 'is-selected' : ''
						}`}
						onClick={() => handleEngineChange('builtin')}
					>
						<span className="ref-settings-segment-title">
							{t('settings.general.browserEngineBuiltin')}
						</span>
						<span className="ref-settings-segment-desc">
							{t('settings.general.browserEngineBuiltinDesc')}
						</span>
					</button>
					<button
						type="button"
						role="radio"
						aria-checked={value.browserEngine === 'external'}
						className={`ref-settings-segment ${
							value.browserEngine === 'external' ? 'is-selected' : ''
						}`}
						onClick={() => handleEngineChange('external')}
					>
						<span className="ref-settings-segment-title">
							{t('settings.general.browserEngineExternal')}
						</span>
						<span className="ref-settings-segment-desc">
							{t('settings.general.browserEngineExternalDesc')}
						</span>
					</button>
				</div>
				<p className="ref-settings-field-hint">{t('settings.general.browserEngineHint')}</p>
			</div>

			<div className="ref-settings-field ref-settings-field--toggle">
				<span>{t('settings.general.computerUse')}</span>
				<button
					type="button"
					className={`ref-settings-toggle ${value.computerEnabled ? 'is-on' : ''}`}
					role="switch"
					aria-checked={value.computerEnabled}
					aria-label={t('settings.general.computerUse')}
					onClick={handleComputerToggle}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
				<p className="ref-settings-field-hint">{t('settings.general.computerUseHint')}</p>
			</div>
		</div>
	);
}
