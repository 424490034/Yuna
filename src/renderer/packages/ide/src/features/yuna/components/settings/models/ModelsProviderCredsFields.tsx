/**
 * 提供商卡片凭证区字段：名称 / 请求范式 / API Key / Base URL / 代理。
 */

import { LLM_PROVIDER_OPTIONS, type ModelRequestParadigm } from '../../../types/llmProvider';
import type { UserLlmProvider } from '../../../utils/modelCatalog';
import type { ProviderProxyOverride } from '../../../../../../../../../shared/ide/proxySettings';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';
import { isValidProxyUrl } from '../../../../../../../../../shared/ide/proxySettings';

interface ModelsProviderCredsFieldsProps {
	/** 目标提供商 */
	provider: UserLlmProvider;
	/** 是否平台托管（只读） */
	isPlatformManaged: boolean;
	/** 代理覆盖模式 */
	proxyMode: ProviderProxyOverride['mode'];
	/** 代理自定义地址读取 */
	providerProxyOverrideUrl: (provider: UserLlmProvider) => string;
	/** 提供商补丁 */
	onPatchProvider: (id: string, patch: Partial<UserLlmProvider>) => void;
	/** 代理覆盖写入 */
	onPatchProviderProxyOverride: (providerId: string, patch: Partial<ProviderProxyOverride>) => void;
}

/**
 * 提供商卡片凭证区字段
 */
export function ModelsProviderCredsFields(props: ModelsProviderCredsFieldsProps) {
	const { provider, isPlatformManaged, proxyMode, providerProxyOverrideUrl, onPatchProvider, onPatchProviderProxyOverride } = props;
	const { t } = useI18n();

	return (
		<div className="ref-settings-provider-creds">
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('settings.providerName')}</span>
				<input
					value={provider.displayName}
					onChange={(e) => onPatchProvider(provider.id, { displayName: e.target.value })}
					placeholder={t('settings.providerNamePh')}
					autoComplete="off"
					disabled={isPlatformManaged}
				/>
			</label>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('settings.requestParadigm')}</span>
				<VoidSelect
					ariaLabel={t('settings.paradigmAria')}
					value={provider.paradigm}
					onChange={(v) => onPatchProvider(provider.id, { paradigm: v as ModelRequestParadigm })}
					options={LLM_PROVIDER_OPTIONS.map((o) => ({
						value: o.id,
						label: t(`settings.paradigm.${o.id}`),
					}))}
					disabled={isPlatformManaged}
				/>
			</label>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('settings.providerApiKey')}</span>
				<input
					value={provider.apiKey ?? ''}
					onChange={(e) => onPatchProvider(provider.id, { apiKey: e.target.value })}
					type="password"
					autoComplete="off"
					placeholder={t('settings.providerApiKeyPh')}
					disabled={isPlatformManaged}
				/>
			</label>
			{provider.paradigm !== 'gemini' ? (
				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('settings.providerBaseUrl')}</span>
					<input
						value={provider.baseURL ?? ''}
						onChange={(e) => onPatchProvider(provider.id, { baseURL: e.target.value })}
						placeholder={
							provider.paradigm === 'anthropic'
								? t('settings.placeholder.anthropicBase')
								: t('settings.placeholder.openaiBase')
						}
						autoComplete="off"
						disabled={isPlatformManaged}
					/>
				</label>
			) : null}
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('settings.providerProxy')}</span>
				{/* info 模式说明置于选择器上方并单行省略（title 悬停看全文） */}
				<p
					className="ref-settings-proxy-hint ref-settings-field-footnote"
					title={
						proxyMode === 'inherit'
							? t('settings.providerProxyInheritHint')
							: t('settings.providerProxyOverrideHint')
					}
				>
					{proxyMode === 'inherit'
						? t('settings.providerProxyInheritHint')
						: t('settings.providerProxyOverrideHint')}
				</p>
				<VoidSelect
					ariaLabel={t('settings.providerProxy')}
					value={proxyMode ?? 'inherit'}
					onChange={(next) =>
						onPatchProviderProxyOverride(provider.id, {
							mode: next as ProviderProxyOverride['mode'],
						})
					}
					options={[
						{ value: 'inherit', label: t('settings.providerProxyInherit') },
						{ value: 'none', label: t('settings.providerProxyNone') },
						{ value: 'custom', label: t('settings.providerProxyCustom') },
					]}
				/>
			</label>
			{proxyMode === 'custom' ? (
				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('settings.providerProxyCustomUrl')}</span>
					{/* info 详情解释置于输入框上方并单行省略（title 悬停看全文） */}
					<p
						className="ref-settings-proxy-hint ref-settings-field-footnote"
						title={t('settings.providerProxyCustomUrlHint')}
					>
						{t('settings.providerProxyCustomUrlHint')}
					</p>
					<input
						value={providerProxyOverrideUrl(provider)}
						onChange={(e) => onPatchProviderProxyOverride(provider.id, { url: e.target.value })}
						autoComplete="off"
						spellCheck={false}
						placeholder="http://127.0.0.1:7890"
					/>
					{providerProxyOverrideUrl(provider).trim() && !isValidProxyUrl(providerProxyOverrideUrl(provider)) ? (
						<p className="ref-settings-proxy-hint ref-settings-field-footnote">
							{t('settings.general.proxyUrlInvalid')}
						</p>
					) : null}
				</label>
			) : null}
		</div>
	);
}
