/**
 * 提供商卡片身份区字段：身份预设选择 + 自定义预设字段 + 用量开关。
 */

import type { UserLlmProvider } from '../../../utils/modelCatalog';
import {
	resolveProviderIdentitySettings,
	resolveProviderIdentityWithOverride,
	type ProviderIdentityPreset,
	type ProviderIdentitySettings,
} from '../../../utils/providerIdentitySettings';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';

interface ModelsProviderIdentityFieldsProps {
	/** 目标提供商 */
	provider: UserLlmProvider;
	/** 当前身份预设（inherit 表示跟随全局） */
	identityPreset: ProviderIdentityPreset;
	/** 全局身份设置（inherit 态与本地覆盖合并预览） */
	globalProviderIdentity: ProviderIdentitySettings;
	/** 身份解析取值源（平台读独立覆盖层，本地读 provider 内嵌字段） */
	identityOverrideSource?: ProviderIdentitySettings;
	/** 身份覆盖写入 */
	onPatchProviderIdentityOverride: (providerId: string, patch: Partial<ProviderIdentitySettings>) => void;
}

/**
 * 提供商卡片身份区字段
 */
export function ModelsProviderIdentityFields(props: ModelsProviderIdentityFieldsProps) {
	const { provider, identityPreset, globalProviderIdentity, identityOverrideSource, onPatchProviderIdentityOverride } = props;
	const { t } = useI18n();

	// info 身份解析取值源：平台提供商读独立覆盖层（与 preset 回显同口径），本地读 provider 内嵌字段
	const providerIdentityResolved =
		identityPreset === 'inherit'
			? resolveProviderIdentityWithOverride(globalProviderIdentity, identityOverrideSource)
			: resolveProviderIdentitySettings(identityOverrideSource);

	return (
		<>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('settings.providerIdentity')}</span>
				<p className="ref-settings-proxy-hint ref-settings-field-footnote">
					{identityPreset === 'inherit'
						? t('settings.providerIdentityInheritHint')
						: t('settings.providerIdentityOverrideHint')}
				</p>
				<VoidSelect
					ariaLabel={t('settings.providerIdentity')}
					value={identityPreset}
					onChange={(next) => {
						const preset = next as ProviderIdentityPreset;
						onPatchProviderIdentityOverride(provider.id, { preset });
					}}
					options={[
						{ value: 'inherit', label: t('settings.providerIdentityInherit') },
						{ value: 'yuna-default', label: t('settings.general.identityPreset.yuna') },
						{ value: 'claude-code', label: t('settings.general.identityPreset.claudeCode') },
						{ value: 'codex', label: t('settings.general.identityPreset.codex') },
						{ value: 'antigravity', label: t('settings.general.identityPreset.antigravity') },
						{ value: 'opencode', label: t('settings.general.identityPreset.opencode') },
						{ value: 'custom', label: t('settings.general.identityPreset.custom') },
					]}
				/>
			</label>
			{identityPreset === 'custom' ? (
				<div className="ref-settings-provider-identity-custom">
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('settings.general.identityUserAgentProduct')}</span>
						<input
							type="text"
							value={providerIdentityResolved.userAgentProduct}
							spellCheck={false}
							onChange={(event) =>
								onPatchProviderIdentityOverride(provider.id, {
									userAgentProduct: event.target.value,
								})
							}
						/>
					</label>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('settings.general.identityEntrypoint')}</span>
						<input
							type="text"
							value={providerIdentityResolved.entrypoint}
							spellCheck={false}
							onChange={(event) =>
								onPatchProviderIdentityOverride(provider.id, {
									entrypoint: event.target.value,
								})
							}
						/>
					</label>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('settings.general.identityAppHeader')}</span>
						<input
							type="text"
							value={providerIdentityResolved.appHeaderValue}
							spellCheck={false}
							onChange={(event) =>
								onPatchProviderIdentityOverride(provider.id, {
									appHeaderValue: event.target.value,
								})
							}
						/>
					</label>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('settings.general.identityClientApp')}</span>
						<input
							type="text"
							value={providerIdentityResolved.clientAppValue}
							spellCheck={false}
							onChange={(event) =>
								onPatchProviderIdentityOverride(provider.id, {
									clientAppValue: event.target.value,
								})
							}
						/>
					</label>
				</div>
			) : null}
			{/* info 仅按覆盖自身预设显示：继承态不显示，避免写回被 inherit 清空覆盖导致空操作 */}
			{identityPreset === 'opencode' ? (
				<label className="ref-settings-field ref-settings-field--compact ref-settings-field--toggle">
					<span>{t('settings.general.identityStreamIncludeUsage')}</span>
					<button
						type="button"
						className={`ref-settings-toggle ${providerIdentityResolved.streamIncludeUsage ? 'is-on' : ''}`}
						role="switch"
						aria-checked={providerIdentityResolved.streamIncludeUsage}
						onClick={() =>
							onPatchProviderIdentityOverride(provider.id, {
								streamIncludeUsage: !providerIdentityResolved.streamIncludeUsage,
							})
						}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
					<p className="ref-settings-proxy-hint ref-settings-field-footnote">
						{t('settings.general.identityStreamIncludeUsageHint')}
					</p>
				</label>
			) : null}
		</>
	);
}
