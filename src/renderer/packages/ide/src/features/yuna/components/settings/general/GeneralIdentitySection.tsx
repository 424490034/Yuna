/**
 * 通用面板「身份预设」区块：预设选择 + 自定义字段 + 请求头预览。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ProviderIdentityExtraHeader, ProviderIdentityPreset, ProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import {
	applyProviderIdentityPreset,
	buildProviderIdentityPreview,
	resolveProviderIdentitySettings,
} from '../../../utils/providerIdentitySettings';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';
import { SettingsOverlayDrawer } from '../SettingsOverlayShells';
import { GeneralIdentityCustomFields } from './GeneralIdentityCustomFields';

interface GeneralIdentitySectionProps {
	/** 全局身份设置 */
	providerIdentity: ProviderIdentitySettings;
	/** 身份设置变更 */
	onChange: (next: ProviderIdentitySettings) => void;
}

/**
 * 通用面板「身份预设」区块
 */
export function GeneralIdentitySection({ providerIdentity, onChange }: GeneralIdentitySectionProps) {
	const { t } = useI18n();
	/** 自定义身份抽屉是否打开 */
	const [customEditorOpen, setCustomEditorOpen] = useState(false);

	// info 解析后的身份设置（预设缺省字段回填）
	const resolved = useMemo(() => resolveProviderIdentitySettings(providerIdentity), [providerIdentity]);

	// info 切离自定义预设时自动收起自定义身份抽屉
	useEffect(() => {
		if (resolved.preset !== 'custom') {
			setCustomEditorOpen(false);
		}
	}, [resolved.preset]);
	// info 请求头预览
	const preview = useMemo(() => buildProviderIdentityPreview(providerIdentity), [providerIdentity]);

	/** 身份设置补丁（切换预设时先按预设重建，再叠加补丁） */
	const patchIdentity = useCallback(
		(patch: Partial<ProviderIdentitySettings>) => {
			const next =
				patch.preset !== undefined
					? { ...applyProviderIdentityPreset(providerIdentity, patch.preset), ...patch }
					: { ...providerIdentity, ...patch };
			onChange(next);
		},
		[providerIdentity, onChange],
	);

	/** 新增一行空白额外请求头 */
	const addExtraHeader = useCallback(() => {
		const next = [...(providerIdentity.extraHeaders ?? []), { id: crypto.randomUUID(), name: '', value: '' }];
		patchIdentity({ extraHeaders: next });
	}, [providerIdentity, patchIdentity]);

	/** 按 id 移除额外请求头 */
	const removeExtraHeader = useCallback(
		(id: string) => {
			patchIdentity({ extraHeaders: (providerIdentity.extraHeaders ?? []).filter((header) => header.id !== id) });
		},
		[providerIdentity, patchIdentity],
	);

	/** 按 id 补丁额外请求头 */
	const patchExtraHeader = useCallback(
		(id: string, patch: Partial<ProviderIdentityExtraHeader>) => {
			patchIdentity({
				extraHeaders: (providerIdentity.extraHeaders ?? []).map((header) =>
					header.id === id ? { ...header, ...patch } : header,
				),
			});
		},
		[providerIdentity, patchIdentity],
	);

	/** 预设文案（用于条件提示） */
	const presetHint =
		resolved.preset === 'claude-code'
			? t('settings.general.identityPresetClaudeCodeHint')
			: resolved.preset === 'codex'
				? t('settings.general.identityPresetCodexHint')
				: resolved.preset === 'antigravity'
					? t('settings.general.identityPresetAntigravityHint')
					: resolved.preset === 'opencode'
						? t('settings.general.identityPresetOpenCodeHint')
						: t('settings.general.identityPresetYunaHint');

	return (
		<section className="ref-settings-section">
			<h2 className="ref-settings-subhead">{t('settings.general.identityTitle')}</h2>
			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-title">{t('settings.general.identityTitle')}</div>
				<p className="ref-settings-agent-card-desc ref-settings-a-desc-top">
					{t('settings.general.identityLead')}
				</p>

				<div className="ref-settings-field ref-settings-field--card-lead">
					<span>{t('settings.general.identityPreset')}</span>
					<VoidSelect
						ariaLabel={t('settings.general.identityPreset')}
						value={resolved.preset}
						onChange={(next) => patchIdentity({ preset: next as ProviderIdentityPreset })}
						options={[
							{ value: 'yuna-default', label: t('settings.general.identityPreset.yuna') },
							{ value: 'claude-code', label: t('settings.general.identityPreset.claudeCode') },
							{ value: 'codex', label: t('settings.general.identityPreset.codex') },
							{ value: 'antigravity', label: t('settings.general.identityPreset.antigravity') },
							{ value: 'opencode', label: t('settings.general.identityPreset.opencode') },
							{ value: 'custom', label: t('settings.general.identityPreset.custom') },
						]}
					/>
					<p className="ref-settings-field-hint">{t('settings.general.identityPresetHint')}</p>
				</div>

				{resolved.preset === 'opencode' ? (
					<div className="ref-settings-field ref-settings-field--toggle">
						<span>{t('settings.general.identityStreamIncludeUsage')}</span>
						<button
							type="button"
							className={`ref-settings-toggle ${resolved.streamIncludeUsage ? 'is-on' : ''}`}
							role="switch"
							aria-checked={resolved.streamIncludeUsage}
							onClick={() => patchIdentity({ streamIncludeUsage: !resolved.streamIncludeUsage })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
						<p className="ref-settings-field-hint">{t('settings.general.identityStreamIncludeUsageHint')}</p>
					</div>
				) : null}

				{resolved.preset === 'custom' ? (
					<div className="ref-settings-field">
						<span>{t('settings.general.identityPreset.custom')}</span>
						<p className="ref-settings-field-hint">
							{`${t('settings.general.identityUserAgentProduct')}: ${resolved.userAgentProduct}`}
						</p>
						<p className="ref-settings-field-hint">
							{`${t('settings.general.identityEntrypoint')}: ${resolved.entrypoint}`}
						</p>
						<p className="ref-settings-field-hint">
							{`${t('settings.general.identityExtraHeaders')}: ${(resolved.extraHeaders ?? []).length}`}
						</p>
						<button
							type="button"
							className="ref-settings-add-model"
							onClick={() => setCustomEditorOpen(true)}
						>
							{t('common.edit')}
						</button>
					</div>
				) : (
					<p className="ref-settings-field-hint ref-settings-a-hint-top4">
						{presetHint}
					</p>
				)}
			</div>

			<div className="ref-settings-agent-card ref-settings-a-card-overlap">
				<div className="ref-settings-agent-card-title">{t('settings.general.identityPreview')}</div>
				<p className="ref-settings-agent-card-desc ref-settings-a-desc-top">
					{t('settings.general.identityPreviewHint')}
				</p>
				<div className="ref-settings-field-hint ref-settings-a-hint-top14">
					<div>
						<strong>User-Agent:</strong> <code className="ref-settings-code">{preview.userAgent}</code>
					</div>
					{preview.headers
						.filter(([name]) => name !== 'User-Agent')
						.map(([name, value]) => (
							<div key={name}>
								<strong>{name}:</strong> <code className="ref-settings-code">{value}</code>
							</div>
						))}
					<div>
						<strong>Anthropic metadata.user_id:</strong> <code className="ref-settings-code">{preview.anthropicUserId}</code>
					</div>
					<div>
						<strong>Stream include_usage:</strong> <code className="ref-settings-code">{String(preview.streamIncludeUsage)}</code>
					</div>
				</div>
			</div>

			<SettingsOverlayDrawer
				open={customEditorOpen}
				title={t('settings.general.identityPreset.custom')}
				width={520}
				onClose={() => setCustomEditorOpen(false)}
			>
				<GeneralIdentityCustomFields
					providerIdentity={providerIdentity}
					onPatch={patchIdentity}
					onAddExtraHeader={addExtraHeader}
					onRemoveExtraHeader={removeExtraHeader}
					onPatchExtraHeader={patchExtraHeader}
				/>
			</SettingsOverlayDrawer>
		</section>
	);
}
