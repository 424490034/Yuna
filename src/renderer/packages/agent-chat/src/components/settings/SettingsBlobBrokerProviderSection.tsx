/** SettingsBlobBrokerProviderSection — 图像外链托管的 provider 原生文件开关。 */
import { useI18n } from '../../i18n';
import type { AgentBlobBrokerSettings } from '../../types/agentSettingsTypes';

type Props = {
	/** 当前外链设置 */
	broker: AgentBlobBrokerSettings;
	/** 局部写回 */
	onChange: (patch: Partial<AgentBlobBrokerSettings>) => void;
};

/** provider 原生文件开关区 */
export function SettingsBlobBrokerProviderSection({ broker, onChange }: Props) {
	const { t } = useI18n();
	const openai = broker.providerFiles?.openai === true;
	const anthropic = broker.providerFiles?.anthropic === true;

	return (
		<div className="ref-settings-field">
			<span>{t('agentSettings.blobBrokerProviderFilesLabel')}</span>
			<div className="ref-settings-agent-card-row">
				<span>{t('agentSettings.blobBrokerProviderOpenai')}</span>
				<button
					type="button"
					className={`ref-settings-toggle ${openai ? 'is-on' : ''}`}
					role="switch"
					aria-checked={openai}
					aria-label={t('agentSettings.blobBrokerProviderOpenai')}
					onClick={() =>
						onChange({ providerFiles: { ...broker.providerFiles, openai: !openai } })
					}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</div>
			<div className="ref-settings-agent-card-row">
				<span>{t('agentSettings.blobBrokerProviderAnthropic')}</span>
				<button
					type="button"
					className={`ref-settings-toggle ${anthropic ? 'is-on' : ''}`}
					role="switch"
					aria-checked={anthropic}
					aria-label={t('agentSettings.blobBrokerProviderAnthropic')}
					onClick={() =>
						onChange({ providerFiles: { ...broker.providerFiles, anthropic: !anthropic } })
					}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</div>
		</div>
	);
}
