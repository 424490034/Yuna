/**
 * 通用面板「IDE 内部下载与更新代理」区块：IDE 内部下载与更新专用代理（代理地址配置）。
 */

import { isValidProxyUrl, type DownloadProxySettings } from '../../../../../../../../../shared/ide/proxySettings';
import { useI18n } from '../../../i18n';

interface GeneralDownloadProxySectionProps {
	/** IDE 内部下载代理设置 */
	value: DownloadProxySettings;
	/** IDE 内部下载代理设置变更 */
	onChange: (next: DownloadProxySettings) => void;
}

/**
 * 通用面板「IDE 内部下载与更新代理」区块
 */
export function GeneralDownloadProxySection({ value, onChange }: GeneralDownloadProxySectionProps) {
	const { t } = useI18n();

	return (
		<section className="ref-settings-section">
			<h2 className="ref-settings-subhead">{t('settings.general.downloadProxyTitle')}</h2>
			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-title">{t('settings.general.downloadProxyTitle')}</div>
				<p className="ref-settings-agent-card-desc ref-settings-a-desc-top">
					{t('settings.general.downloadProxyLead')}
				</p>

				<div className="ref-settings-field ref-settings-field--toggle ref-settings-field--card-lead">
					<span>{t('settings.general.downloadProxyEnable')}</span>
					<button
						type="button"
						className={`ref-settings-toggle ${value.enabled ? 'is-on' : ''}`}
						role="switch"
						aria-checked={value.enabled}
						onClick={() => onChange({ ...value, enabled: !value.enabled })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
					<p className="ref-settings-field-hint">{t('settings.general.downloadProxyEnableHint')}</p>
				</div>

				{value.enabled ? (
					<>
						<div className="ref-settings-field">
							<span>{t('settings.general.downloadProxyUrl')}</span>
							<input
								type="text"
								value={value.url}
								spellCheck={false}
								placeholder="http://127.0.0.1:7890"
								aria-label={t('settings.general.downloadProxyUrl')}
								onChange={(event) => onChange({ ...value, url: event.target.value })}
							/>
							<p className="ref-settings-field-hint">{t('settings.general.downloadProxyUrlHint')}</p>
							{value.url.trim() && !isValidProxyUrl(value.url) ? (
								<p className="ref-settings-field-hint ref-settings-field-hint--error">
									{t('settings.general.proxyUrlInvalid')}
								</p>
							) : null}
						</div>

						<div className="ref-settings-field">
							<span>{t('settings.general.downloadProxyNoProxy')}</span>
							<input
								type="text"
								value={value.noProxy}
								spellCheck={false}
								placeholder="localhost, 192.168.0.0/16"
								aria-label={t('settings.general.downloadProxyNoProxy')}
								onChange={(event) => onChange({ ...value, noProxy: event.target.value })}
							/>
							<p className="ref-settings-field-hint">{t('settings.general.downloadProxyNoProxyHint')}</p>
						</div>
					</>
				) : null}
			</div>
		</section>
	);
}
