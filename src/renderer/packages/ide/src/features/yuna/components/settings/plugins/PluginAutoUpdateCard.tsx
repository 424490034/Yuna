/**
 * PluginAutoUpdateCard — 市场自动更新配置与手动检查/升级
 *
 * 模式：off 不检查；notify 启动检查并提示；auto 启动检查并自动升级。
 * 所有后端交互按钮带 loading，避免重复请求。
 */
import { useMemo } from 'react';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';
import { usePluginAutoUpdate } from './usePluginAutoUpdate';

/** 平台 shell 类型 */
type ShellApi = NonNullable<Window['yunaShell']>;

/** 组件入参 */
export interface PluginAutoUpdateCardProps {
	/** 平台 shell */
	shell: ShellApi | null;
	/** 升级完成后的刷新回调 */
	onApplied?: () => void;
}

/** 自动更新卡片 */
export function PluginAutoUpdateCard({ shell, onApplied }: PluginAutoUpdateCardProps) {
	const { t } = useI18n();
	const autoUpdate = usePluginAutoUpdate({ shell, onApplied, t });
	const modeOptions = useMemo(
		() => [
			{ value: 'off', label: t('settings.plugins.autoUpdateMode.off') },
			{ value: 'notify', label: t('settings.plugins.autoUpdateMode.notify') },
			{ value: 'auto', label: t('settings.plugins.autoUpdateMode.auto') },
		],
		[t],
	);
	const modeHint = useMemo(() => {
		if (autoUpdate.mode === 'off') {
			return t('settings.plugins.autoUpdateMode.offDesc');
		}
		return autoUpdate.mode === 'auto'
			? t('settings.plugins.autoUpdateMode.autoDesc')
			: t('settings.plugins.autoUpdateMode.notifyDesc');
	}, [autoUpdate.mode, t]);

	return (
		<div className="ref-settings-agent-card ref-settings-plugins-autoupdate-card">
			<div className="ref-settings-plugins-autoupdate-head">
				<div className="ref-settings-plugins-autoupdate-copy">
					<strong className="ref-settings-agent-card-title">{t('settings.plugins.autoUpdateTitle')}</strong>
					<p className="ref-settings-agent-card-desc">{t('settings.plugins.autoUpdateDesc')}</p>
				</div>
				<div className="ref-settings-plugins-autoupdate-actions">
					<label className="ref-settings-field ref-settings-plugins-autoupdate-mode">
						<span>{t('settings.plugins.autoUpdateModeLabel')}</span>
						<VoidSelect
							ariaLabel={t('settings.plugins.autoUpdateModeLabel')}
							value={autoUpdate.mode}
							onChange={(value) =>
								void autoUpdate.changeMode(value === 'off' || value === 'auto' ? value : 'notify')
							}
							options={modeOptions}
						/>
					</label>
					<button
						type="button"
						className="ref-settings-agent-new-btn"
						onClick={() => void autoUpdate.check()}
						disabled={autoUpdate.loading || autoUpdate.checking || autoUpdate.saving}
					>
						<span>
							{autoUpdate.checking ? t('settings.plugins.checkingUpdates') : t('settings.plugins.checkUpdates')}
						</span>
					</button>
					<button
						type="button"
						className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
						onClick={() => void autoUpdate.upgradeAll()}
						disabled={autoUpdate.loading || autoUpdate.upgrading || autoUpdate.rows.length === 0}
					>
						<span>{autoUpdate.upgrading ? t('settings.plugins.upgradingAll') : t('settings.plugins.upgradeAll')}</span>
					</button>
				</div>
			</div>
			<p className="ref-settings-proxy-hint">{modeHint}</p>
			{autoUpdate.notice ? (
				<div
					className={`ref-settings-plugins-inline-${autoUpdate.notice.kind === 'error' ? 'error' : 'notice'}`}
					role={autoUpdate.notice.kind === 'error' ? 'alert' : 'status'}
				>
					{autoUpdate.notice.text}
				</div>
			) : null}
			{autoUpdate.rows.length > 0 ? (
				<div className="ref-settings-plugins-update-list">
					{autoUpdate.rows.map((row) => (
						<div key={`${row.marketplaceName}:${row.pluginName}:${row.scope}`} className="ref-settings-plugins-update-row">
							<span className="ref-settings-plugins-update-name">{row.pluginName}</span>
							<span className="ref-settings-plugins-badge">{row.marketplaceName}</span>
							<span className="ref-settings-plugins-update-version">{`${row.from} → ${row.to}`}</span>
						</div>
					))}
				</div>
			) : null}
			{autoUpdate.status && autoUpdate.status.upgraded.length > 0 ? (
				<p className="ref-settings-proxy-hint">
					{t('settings.plugins.lastAutoUpdate', { count: String(autoUpdate.status.upgraded.length) })}
				</p>
			) : null}
		</div>
	);
}
