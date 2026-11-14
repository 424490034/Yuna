/** SettingsBlobBrokerSelfHostedSection — 图像外链托管的 HTTP 上传器字段。 */
import { useI18n } from '../../i18n';
import type { AgentBlobBrokerSettings } from '../../types/agentSettingsTypes';

type Props = {
	/** 当前外链设置 */
	broker: AgentBlobBrokerSettings;
	/** 局部写回 */
	onChange: (patch: Partial<AgentBlobBrokerSettings>) => void;
};

/** 自托管上传器字段区 */
export function SettingsBlobBrokerSelfHostedSection({ broker, onChange }: Props) {
	const { t } = useI18n();
	const selfHosted = broker.selfHosted ?? {};

	return (
		<>
			<label className="ref-settings-field">
				<span>{t('agentSettings.blobBrokerSelfHostedEndpointLabel')}</span>
				<input
					type="text"
					spellCheck={false}
					placeholder="https://example.com/upload"
					value={selfHosted.endpoint ?? ''}
					aria-label={t('agentSettings.blobBrokerSelfHostedEndpointLabel')}
					onChange={(event) =>
						onChange({ selfHosted: { ...selfHosted, endpoint: event.target.value } })
					}
				/>
				<span className="ref-settings-field-hint">
					{t('agentSettings.blobBrokerSelfHostedEndpointHint')}
				</span>
			</label>
			<label className="ref-settings-field">
				<span>{t('agentSettings.blobBrokerSelfHostedTokenLabel')}</span>
				<input
					type="password"
					spellCheck={false}
					value={selfHosted.token ?? ''}
					aria-label={t('agentSettings.blobBrokerSelfHostedTokenLabel')}
					onChange={(event) =>
						onChange({ selfHosted: { ...selfHosted, token: event.target.value } })
					}
				/>
				<span className="ref-settings-field-hint">
					{t('agentSettings.blobBrokerSelfHostedTokenHint')}
				</span>
			</label>
			<label className="ref-settings-field">
				<span>{t('agentSettings.blobBrokerSelfHostedFieldLabel')}</span>
				<input
					type="text"
					spellCheck={false}
					value={selfHosted.fieldName ?? 'file'}
					aria-label={t('agentSettings.blobBrokerSelfHostedFieldLabel')}
					onChange={(event) =>
						onChange({ selfHosted: { ...selfHosted, fieldName: event.target.value } })
					}
				/>
			</label>
		</>
	);
}
