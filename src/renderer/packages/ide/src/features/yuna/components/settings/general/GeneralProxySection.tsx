/**
 * 通用面板「网络代理」区块：全局代理开关与地址配置。
 */

import { isValidProxyUrl, type GlobalProxySettings } from '../../../../../../../../../shared/ide/proxySettings';
import { useI18n } from '../../../i18n';

interface GeneralProxySectionProps {
	/** 全局代理设置 */
	value: GlobalProxySettings;
	/** 代理设置变更 */
	onChange: (next: GlobalProxySettings) => void;
}

/**
 * 通用面板「网络代理」区块
 */
export function GeneralProxySection({ value, onChange }: GeneralProxySectionProps) {
	const { t } = useI18n();

	return (
		<section className="ref-settings-section">
			<h2 className="ref-settings-subhead">{t('settings.general.proxyTitle')}</h2>
			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-title">{t('settings.general.proxyTitle')}</div>
				<p className="ref-settings-agent-card-desc ref-settings-a-desc-top">
					{t('settings.general.proxyLead')}
				</p>

				<div className="ref-settings-field ref-settings-field--toggle ref-settings-field--card-lead">
					<span>{t('settings.general.proxyEnable')}</span>
					<button
						type="button"
						className={`ref-settings-toggle ${value.enabled ? 'is-on' : ''}`}
						role="switch"
						aria-checked={value.enabled}
						onClick={() => onChange({ ...value, enabled: !value.enabled })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
					<p className="ref-settings-field-hint">{t('settings.general.proxyEnableHint')}</p>
				</div>

				<div className="ref-settings-field ref-settings-field--toggle">
					<span>{t('settings.general.proxyUseSystem')}</span>
					<button
						type="button"
						className={`ref-settings-toggle ${value.useSystemProxy ? 'is-on' : ''}`}
						role="switch"
						aria-checked={value.useSystemProxy}
						disabled={value.enabled}
						onClick={() => onChange({ ...value, useSystemProxy: !value.useSystemProxy })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
					<p className="ref-settings-field-hint">
						{t('settings.general.proxyUseSystemHint')}
					</p>
				</div>

				{value.enabled ? (
					<>
						<div className="ref-settings-field">
							<span>{t('settings.general.proxyUrl')}</span>
							<input
								type="text"
								value={value.url}
								spellCheck={false}
								placeholder="http://127.0.0.1:7890"
								aria-label={t('settings.general.proxyUrl')}
								onChange={(event) => onChange({ ...value, url: event.target.value })}
							/>
							<p className="ref-settings-field-hint">{t('settings.general.proxyUrlHint')}</p>
							{value.url.trim() && !isValidProxyUrl(value.url) ? (
								<p className="ref-settings-field-hint ref-settings-field-hint--error">
									{t('settings.general.proxyUrlInvalid')}
								</p>
							) : null}
						</div>

						<div className="ref-settings-field">
							<span>{t('settings.general.proxyNoProxy')}</span>
							<input
								type="text"
								value={value.noProxy}
								spellCheck={false}
								placeholder="localhost, 192.168.0.0/16"
								aria-label={t('settings.general.proxyNoProxy')}
								onChange={(event) => onChange({ ...value, noProxy: event.target.value })}
							/>
							<p className="ref-settings-field-hint">{t('settings.general.proxyNoProxyHint')}</p>
						</div>
					</>
				) : null}
			</div>
		</section>
	);
}
