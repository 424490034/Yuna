/**
 * 单提供商复制状态：草稿生成、取消与保存。
 */

import { useCallback, useState } from 'react';
import type { TFunction } from '../../../../../../../agent-chat/src/i18n';
import type { ProviderPoliciesSettings } from '../../../../../../../agent-chat/src/types/providerPolicyTypes';
import type { ProviderIdentitySettings } from '../../../../../../../agent-chat/src/utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../../../../../../../shared/ide/proxySettings';
import type { UserLlmProvider, UserModelEntry } from '../../../../../../../agent-chat/src/utils/modelCatalog';
import {
	createModelProviderCopyDraft,
	type ModelProviderCopyDraft,
	type ModelProviderCopySource,
} from '../../../utils/modelProviderBackupApply';
import { isPlatformProviderId, providerPolicyKeyOf } from '../../../utils/providerPolicyKey';

/** 复制 hook 入参 */
export interface UseProviderCopyOptions {
	localModels: readonly UserModelEntry[];
	platformModels: readonly UserModelEntry[];
	platformIdentityOverrides?: Record<string, ProviderIdentitySettings>;
	platformProxyOverrides?: Record<string, ProviderProxyOverride>;
	providerPolicies?: ProviderPoliciesSettings;
	saveProviderCopy: (draft: ModelProviderCopyDraft) => void;
	showTransientToast?: (ok: boolean, text: string, durationMs?: number) => void;
	t: TFunction;
}

/** 复制 hook 返回 */
export interface UseProviderCopyResult {
	copyDraft: ModelProviderCopyDraft | null;
	startCopy: (provider: UserLlmProvider) => void;
	closeCopy: () => void;
	saveCopy: (draft: ModelProviderCopyDraft) => void;
}

/** 复制草稿状态与动作 */
export function useProviderCopy(options: UseProviderCopyOptions): UseProviderCopyResult {
	const {
		localModels,
		platformModels,
		platformIdentityOverrides,
		platformProxyOverrides,
		providerPolicies = {},
		saveProviderCopy,
		showTransientToast,
		t,
	} = options;
	const [copyDraft, setCopyDraft] = useState<ModelProviderCopyDraft | null>(null);

	/** 生成复制草稿并补上“副本”名称后缀 */
	const startCopy = useCallback(
		(provider: UserLlmProvider) => {
			const isPlatform = isPlatformProviderId(provider.id);
			const sourceProvider: UserLlmProvider = isPlatform
				? {
						...provider,
						...(platformIdentityOverrides?.[provider.id]
							? { providerIdentity: platformIdentityOverrides[provider.id] }
							: {}),
						...(platformProxyOverrides?.[provider.id]
							? { proxy: platformProxyOverrides[provider.id] }
							: {}),
					}
				: provider;
			const source: ModelProviderCopySource = {
				source: isPlatform ? 'platform' : 'local',
				provider: sourceProvider,
				models: (isPlatform ? platformModels : localModels).filter((model) => model.providerId === provider.id),
				policy: providerPolicies[providerPolicyKeyOf(provider)],
			};
			const draft = createModelProviderCopyDraft(source);
			const baseName = (draft.provider.displayName ?? '').trim() || t('settings.providerUntitled');
			setCopyDraft({
				...draft,
				provider: { ...draft.provider, displayName: t('settings.providerCopy.copyName', { name: baseName }) },
			});
		},
		[localModels, platformIdentityOverrides, platformModels, platformProxyOverrides, providerPolicies, t],
	);

	/** 关闭复制草稿；取消不写入 */
	const closeCopy = useCallback(() => {
		setCopyDraft(null);
	}, []);

	/** 保存草稿并提示结果 */
	const saveCopy = useCallback(
		(draft: ModelProviderCopyDraft) => {
			saveProviderCopy(draft);
			setCopyDraft(null);
			showTransientToast?.(true, t('settings.providerCopy.saved', { name: draft.provider.displayName }));
		},
		[saveProviderCopy, showTransientToast, t],
	);

	return { copyDraft, startCopy, closeCopy, saveCopy };
}
