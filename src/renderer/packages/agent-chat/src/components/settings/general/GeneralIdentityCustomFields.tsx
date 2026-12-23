/**
 * 通用面板「身份预设」自定义字段：custom 预设下的请求头与提示词前缀配置。
 */

import type { ProviderIdentityExtraHeader, ProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import { useI18n } from '../../../i18n';

interface GeneralIdentityCustomFieldsProps {
	/** 全局身份设置（原值，含未 resolve 的原始字段） */
	providerIdentity: ProviderIdentitySettings;
	/** 身份设置补丁 */
	onPatch: (patch: Partial<ProviderIdentitySettings>) => void;
	/** 新增额外请求头 */
	onAddExtraHeader: () => void;
	/** 移除额外请求头 */
	onRemoveExtraHeader: (id: string) => void;
	/** 补丁额外请求头 */
	onPatchExtraHeader: (id: string, patch: Partial<ProviderIdentityExtraHeader>) => void;
}

/**
 * 「身份预设」自定义字段
 */
export function GeneralIdentityCustomFields(props: GeneralIdentityCustomFieldsProps) {
	const { providerIdentity, onPatch, onAddExtraHeader, onRemoveExtraHeader, onPatchExtraHeader } = props;
	const { t } = useI18n();

	return (
		<>
			<div className="ref-settings-field">
				<span>{t('settings.general.identityUserAgentProduct')}</span>
				<input
					type="text"
					value={providerIdentity.userAgentProduct}
					spellCheck={false}
					onChange={(event) => onPatch({ userAgentProduct: event.target.value })}
				/>
				<p className="ref-settings-field-hint">{t('settings.general.identityUserAgentProductHint')}</p>
			</div>

			<div className="ref-settings-field">
				<span>{t('settings.general.identityEntrypoint')}</span>
				<input
					type="text"
					value={providerIdentity.entrypoint}
					spellCheck={false}
					onChange={(event) => onPatch({ entrypoint: event.target.value })}
				/>
				<p className="ref-settings-field-hint">{t('settings.general.identityEntrypointHint')}</p>
			</div>

			<div className="ref-settings-field">
				<span>{t('settings.general.identityAppHeaderName')}</span>
				<div className="ref-settings-identity-extra-row">
					<input
						type="text"
						value={providerIdentity.appHeaderName ?? ''}
						spellCheck={false}
						aria-label={t('settings.general.identityAppHeaderName')}
						placeholder="x-app"
						onChange={(event) => onPatch({ appHeaderName: event.target.value })}
					/>
					<input
						type="text"
						value={providerIdentity.appHeaderValue ?? ''}
						spellCheck={false}
						aria-label={t('settings.general.identityAppHeader')}
						placeholder="desktop"
						onChange={(event) => onPatch({ appHeaderValue: event.target.value })}
					/>
				</div>
				<p className="ref-settings-field-hint">{t('settings.general.identityAppHeaderNameHint')}</p>
			</div>

			<div className="ref-settings-field">
				<span>{t('settings.general.identityClientAppHeaderName')}</span>
				<div className="ref-settings-identity-extra-row">
					<input
						type="text"
						value={providerIdentity.clientAppHeaderName ?? ''}
						spellCheck={false}
						aria-label={t('settings.general.identityClientAppHeaderName')}
						placeholder="x-client-app"
						onChange={(event) => onPatch({ clientAppHeaderName: event.target.value })}
					/>
					<input
						type="text"
						value={providerIdentity.clientAppValue ?? ''}
						spellCheck={false}
						aria-label={t('settings.general.identityClientApp')}
						placeholder="yuna-ide"
						onChange={(event) => onPatch({ clientAppValue: event.target.value })}
					/>
				</div>
				<p className="ref-settings-field-hint">{t('settings.general.identityClientAppHeaderNameHint')}</p>
			</div>

			<div className="ref-settings-field">
				<span>{t('settings.general.identitySessionHeaderName')}</span>
				<input
					type="text"
					value={providerIdentity.sessionHeaderName ?? ''}
					spellCheck={false}
					placeholder="X-Yuna-Session-Id"
					onChange={(event) => onPatch({ sessionHeaderName: event.target.value })}
				/>
				<p className="ref-settings-field-hint">{t('settings.general.identitySessionHeaderNameHint')}</p>
			</div>

			<div className="ref-settings-field">
				<span>{t('settings.general.identitySystemPromptText')}</span>
				<textarea
					value={providerIdentity.systemPromptPrefix}
					spellCheck={false}
					onChange={(event) => onPatch({ systemPromptPrefix: event.target.value })}
				/>
				<p className="ref-settings-field-hint">{t('settings.general.identitySystemPromptTextHint')}</p>
			</div>

			<div className="ref-settings-field">
				<span>{t('settings.general.identityExtraHeaders')}</span>
				{(providerIdentity.extraHeaders ?? []).map((header) => (
					<div key={header.id} className="ref-settings-identity-extra-row">
						<input
							type="text"
							value={header.name}
							spellCheck={false}
							placeholder={t('settings.general.identityExtraHeaderNamePlaceholder')}
							onChange={(event) => onPatchExtraHeader(header.id, { name: event.target.value })}
						/>
						<input
							type="text"
							value={header.value}
							spellCheck={false}
							placeholder={t('settings.general.identityExtraHeaderValuePlaceholder')}
							onChange={(event) => onPatchExtraHeader(header.id, { value: event.target.value })}
						/>
						<button
							type="button"
							className="ref-settings-identity-extra-remove"
							aria-label={t('settings.general.identityExtraHeaderRemove')}
							onClick={() => onRemoveExtraHeader(header.id)}
						>
							×
						</button>
					</div>
				))}
				<button type="button" className="ref-settings-identity-extra-add" onClick={onAddExtraHeader}>
					{t('settings.general.identityExtraHeaderAdd')}
				</button>
				<p className="ref-settings-field-hint">{t('settings.general.identityExtraHeadersHint')}</p>
			</div>
		</>
	);
}
