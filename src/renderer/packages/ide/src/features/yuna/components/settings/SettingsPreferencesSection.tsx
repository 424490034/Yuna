// info 通用面板「偏好设置」区块：默认启动窗口（下拉三选）+ 会话自动滚动开关，后续偏好项按区块内追加扩展

import { useCallback } from 'react';

import { useI18n } from '../../i18n/I18nContext';
import { VoidSelect } from '../common/VoidSelect';
import { IconRefresh } from '../common/icons';
import {
	DEFAULT_STARTUP_WINDOW_PREFERENCE,
	writeStepSummariesEnabled,
	type StartupWindowPreference,
} from '../../utils/preferencesSettings';
import { useStepSummariesEnabled } from '../../hooks/useStepSummariesEnabled';

/** 面板属性 */
interface Props {
	/** 当前默认启动窗口偏好 */
	value: StartupWindowPreference;
	/** 偏好变更回调 */
	onChange: (next: StartupWindowPreference) => void;
	/** 会话自动滚动开关当前值 */
	chatAutoScrollEnabled: boolean;
	/** 会话自动滚动开关变更回调 */
	onChangeChatAutoScrollEnabled: (next: boolean) => void;
}

/** 通用面板「偏好设置」区块 */
export function SettingsPreferencesSection({
	value,
	onChange,
	chatAutoScrollEnabled,
	onChangeChatAutoScrollEnabled,
}: Props) {
	const { t } = useI18n();
	/** 逐条工具步摘要开关（display.stepSummaries）：本地偏好直读直写并即时同步 */
	const stepSummariesEnabled = useStepSummariesEnabled();

	/** 切换逐条工具步摘要开关 */
	const handleToggleStepSummaries = useCallback(() => {
		writeStepSummariesEnabled(!stepSummariesEnabled);
	}, [stepSummariesEnabled]);

	/** 切换默认启动窗口偏好 */
	const handleStartupWindowChange = useCallback(
		(next: string) => {
			onChange(next === 'agent' || next === 'editor' ? next : 'system');
		},
		[onChange],
	);

	/** 切换会话自动滚动开关 */
	const handleToggleChatAutoScroll = useCallback(() => {
		onChangeChatAutoScrollEnabled(!chatAutoScrollEnabled);
	}, [chatAutoScrollEnabled, onChangeChatAutoScrollEnabled]);

	/** 当前是否已是默认值（决定恢复按钮禁用态） */
	const isDefault = value === DEFAULT_STARTUP_WINDOW_PREFERENCE;

	/** 恢复默认启动窗口偏好（经父级现有保存链路即时落盘） */
	const handleResetToDefault = useCallback(() => {
		onChange(DEFAULT_STARTUP_WINDOW_PREFERENCE);
	}, [onChange]);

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
					<div className="ref-settings-value-row">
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
						<button
							type="button"
							className="ref-settings-inline-btn"
							onClick={handleResetToDefault}
							disabled={isDefault}
							title={t('settings.general.startupWindowReset')}
							aria-label={t('settings.general.startupWindowReset')}
						>
							<IconRefresh />
						</button>
					</div>
				</div>

				<div className="ref-settings-field ref-settings-field--card-lead">
					<span>{t('settings.general.chatAutoScroll')}</span>
					<p className="ref-settings-proxy-hint">{t('settings.general.chatAutoScrollHint')}</p>
					<button
						type="button"
						className={`ref-settings-toggle ${chatAutoScrollEnabled ? 'is-on' : ''}`}
						role="switch"
						aria-checked={chatAutoScrollEnabled}
						aria-label={t('settings.general.chatAutoScroll')}
						onClick={handleToggleChatAutoScroll}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>

				<div className="ref-settings-field ref-settings-field--card-lead">
					<span>{t('settings.general.stepSummaries')}</span>
					<p className="ref-settings-proxy-hint">{t('settings.general.stepSummariesHint')}</p>
					<button
						type="button"
						className={`ref-settings-toggle ${stepSummariesEnabled ? 'is-on' : ''}`}
						role="switch"
						aria-checked={stepSummariesEnabled}
						aria-label={t('settings.general.stepSummaries')}
						onClick={handleToggleStepSummaries}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>
		</section>
	);
}
