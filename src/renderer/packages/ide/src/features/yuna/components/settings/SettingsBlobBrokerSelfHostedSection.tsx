/** SettingsBlobBrokerSelfHostedSection — 图像外链托管的 HTTP 上传器字段。 */
import { useEffect, useRef, useState } from 'react';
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
	// info 已保存令牌只显示占位，绝不把明文/密文回显到输入框
	const [tokenDraft, setTokenDraft] = useState('');
	const savedTokenRef = useRef(selfHosted.token ?? '');
	const hasSavedToken = (selfHosted.token ?? '').length > 0;

	// 输入框为空时同步最近一次已保存令牌（用于清空输入后恢复，避免误删）
	useEffect(() => {
		if (!tokenDraft) {
			savedTokenRef.current = selfHosted.token ?? '';
		}
	}, [selfHosted.token, tokenDraft]);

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
					value={tokenDraft}
					placeholder={
						hasSavedToken
							? t('agentSettings.blobBrokerSelfHostedTokenSavedPlaceholder')
							: undefined
					}
					aria-label={t('agentSettings.blobBrokerSelfHostedTokenLabel')}
					onChange={(event) => {
						const next = event.target.value;
						setTokenDraft(next);
						onChange({
							selfHosted: {
								...selfHosted,
								token: next || savedTokenRef.current,
							},
						});
					}}
					onBlur={() => {
						// info 失焦后回到占位展示，避免输入框长期残留明文
						if (tokenDraft) {
							savedTokenRef.current = selfHosted.token ?? tokenDraft;
							setTokenDraft('');
						}
					}}
				/>
				<span className="ref-settings-field-hint">
					{hasSavedToken
						? t('agentSettings.blobBrokerSelfHostedTokenSavedHint')
						: t('agentSettings.blobBrokerSelfHostedTokenHint')}
				</span>
				{hasSavedToken ? (
					<button
						type="button"
						className="ref-settings-agent-new-btn"
						onClick={() => {
							savedTokenRef.current = '';
							setTokenDraft('');
							onChange({ selfHosted: { ...selfHosted, token: '' } });
						}}
					>
						{t('agentSettings.blobBrokerSelfHostedTokenClear')}
					</button>
				) : null}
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
