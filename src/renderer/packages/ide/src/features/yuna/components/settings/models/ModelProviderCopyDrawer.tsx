/**
 * 复制提供商草稿抽屉：在本地编辑副本，保存时才写回。
 */

import { useCallback, useState } from 'react';
import { Button } from 'antd';
import { useI18n } from '../../../../../../../agent-chat/src/i18n';
import type { ProviderIdentityPreset, ProviderIdentitySettings } from '../../../../../../../agent-chat/src/utils/providerIdentitySettings';
import type { ProviderPolicySetting } from '../../../../../../../agent-chat/src/types/providerPolicyTypes';
import type { ProviderProxyOverride } from '../../../../../../../../../shared/ide/proxySettings';
import type { UserLlmProvider } from '../../../../../../../agent-chat/src/utils/modelCatalog';
import type { ModelProviderCopyDraft } from '../../../utils/modelProviderBackupApply';
import { SettingsOverlayDrawer } from '../../../../../../../agent-chat/src/components/settings/SettingsOverlayShells';
import { ModelsProviderConfigFields } from '../../../../../../../agent-chat/src/components/settings/models/ModelsProviderConfigFields';

/** 复制抽屉入参 */
export interface ModelProviderCopyDrawerProps {
	draft: ModelProviderCopyDraft;
	globalProviderIdentity: ProviderIdentitySettings;
	onClose: () => void;
	onSave: (draft: ModelProviderCopyDraft) => void;
}

/** 克隆草稿，避免抽屉编辑污染父级状态 */
function cloneDraft(draft: ModelProviderCopyDraft): ModelProviderCopyDraft {
	return {
		provider: {
			...draft.provider,
			...(draft.provider.providerIdentity
				? { providerIdentity: { ...draft.provider.providerIdentity } }
				: {}),
			...(draft.provider.proxy ? { proxy: { ...draft.provider.proxy } } : {}),
		},
		models: draft.models.map((model) => ({ ...model })),
		...(draft.policy ? { policy: { ...draft.policy } } : {}),
		credentialsMissing: draft.credentialsMissing,
	};
}

/** 归一策略空值 */
function normalizePolicy(value: ProviderPolicySetting): ProviderPolicySetting | undefined {
	const disabledReason = value.disabledReason?.trim() ?? '';
	const loginWarning = value.loginWarning?.trim() ?? '';
	if (!disabledReason && !loginWarning) {
		return undefined;
	}
	return {
		...(disabledReason ? { disabledReason } : {}),
		...(loginWarning ? { loginWarning } : {}),
	};
}

/**
 * 复制提供商草稿抽屉
 */
export function ModelProviderCopyDrawer(props: ModelProviderCopyDrawerProps) {
	const { draft: sourceDraft, globalProviderIdentity, onClose, onSave } = props;
	const { t } = useI18n();
	const [draft, setDraft] = useState<ModelProviderCopyDraft>(() => cloneDraft(sourceDraft));

	/** 本地编辑提供商基础字段 */
	const patchProvider = useCallback((_id: string, patch: Partial<UserLlmProvider>) => {
		setDraft((previous) => ({ ...previous, provider: { ...previous.provider, ...patch } }));
	}, []);

	/** 本地编辑身份覆盖 */
	const patchIdentity = useCallback((_id: string, patch: Partial<ProviderIdentitySettings>) => {
		setDraft((previous) => {
			const current: ProviderIdentitySettings = previous.provider.providerIdentity ?? { preset: 'inherit' };
			const next: ProviderIdentitySettings = { ...current, ...patch };
			const providerIdentity =
				next.preset === 'inherit' || next.preset === undefined ? undefined : next;
			return { ...previous, provider: { ...previous.provider, providerIdentity } };
		});
	}, []);

	/** 本地编辑代理覆盖 */
	const patchProxy = useCallback((_id: string, patch: Partial<ProviderProxyOverride>) => {
		setDraft((previous) => {
			const current: ProviderProxyOverride = previous.provider.proxy ?? {};
			const next: ProviderProxyOverride = { ...current, ...patch };
			const proxy = next.mode === 'inherit' || (next.mode === undefined && !next.url) ? undefined : next;
			return { ...previous, provider: { ...previous.provider, proxy } };
		});
	}, []);

	/** 本地编辑策略 */
	const patchPolicy = useCallback((next: ProviderPolicySetting) => {
		setDraft((previous) => ({ ...previous, policy: normalizePolicy(next) }));
	}, []);

	/** 读取草稿代理地址 */
	const proxyUrlOf = useCallback((provider: UserLlmProvider) => provider.proxy?.url ?? '', []);

	/** 保存副本；名称为空时不提交 */
	const handleSave = useCallback(() => {
		const displayName = (draft.provider.displayName ?? '').trim();
		if (!displayName) {
			return;
		}
		onSave({ ...draft, provider: { ...draft.provider, displayName } });
	}, [draft, onSave]);

	/** 身份预设 */
	const identityPreset: ProviderIdentityPreset = draft.provider.providerIdentity?.preset ?? 'inherit';
	/** 代理模式 */
	const proxyMode: ProviderProxyOverride['mode'] = draft.provider.proxy?.mode ?? 'inherit';

	/** 底部操作区 */
	const footer = (
		<div className="ref-settings-ocp-actions">
			<Button autoInsertSpace={false} onClick={onClose}>
				{t('common.cancel')}
			</Button>
			<Button
				type="primary"
				autoInsertSpace={false}
				disabled={!(draft.provider.displayName ?? '').trim()}
				onClick={handleSave}
			>
				{t('common.save')}
			</Button>
		</div>
	);

	return (
		<SettingsOverlayDrawer
			open
			onClose={onClose}
			title={t('settings.providerCopy.title')}
			width={520}
			rootClassName="ref-models-provider-copy-drawer"
			footer={footer}
		>
			<div className="ref-settings-provider-copy-notice">
				<p className="ref-settings-provider-transfer-desc">{t('settings.providerCopy.help')}</p>
				<p className="ref-settings-field-hint">
					{t('settings.providerCopy.modelsCopied', { count: draft.models.length })}
				</p>
				{draft.credentialsMissing ? (
					<p className="ref-settings-provider-transfer-warning" role="status">
						{t('settings.providerCopy.credentialsMissing')}
					</p>
				) : null}
			</div>
			<ModelsProviderConfigFields
				provider={draft.provider}
				isPlatformManaged={false}
				identityPreset={identityPreset}
				globalProviderIdentity={globalProviderIdentity}
				identityOverrideSource={draft.provider.providerIdentity}
				policy={draft.policy}
				proxyMode={proxyMode}
				providerProxyOverrideUrl={proxyUrlOf}
				onPatchProvider={patchProvider}
				onPatchProviderIdentityOverride={patchIdentity}
				onPatchProviderProxyOverride={patchProxy}
				onPolicyChange={patchPolicy}
			/>
		</SettingsOverlayDrawer>
	);
}
