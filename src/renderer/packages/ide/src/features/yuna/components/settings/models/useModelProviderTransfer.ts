/**
 * 模型提供商导入导出与复制总入口：组合导出、导入与复制三个状态 hook。
 */

import type { TFunction } from '../../../../../../../agent-chat/src/i18n';
import type { ProviderPoliciesSettings } from '../../../../../../../agent-chat/src/types/providerPolicyTypes';
import type { ProviderIdentitySettings } from '../../../../../../../agent-chat/src/utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../../../../../../../shared/ide/proxySettings';
import type { UserLlmProvider, UserModelEntry } from '../../../../../../../agent-chat/src/utils/modelCatalog';
import type { ModelProviderCopyDraft, ModelProviderImportResult } from '../../../utils/modelProviderBackupApply';
import { useProviderExport, type UseProviderExportResult } from './useProviderExport';
import { useProviderImport, type UseProviderImportResult } from './useProviderImport';
import { useProviderCopy, type UseProviderCopyResult } from './useProviderCopy';

/** 总 hook 入参 */
export interface UseModelProviderTransferOptions {
	localProviders: readonly UserLlmProvider[];
	localModels: readonly UserModelEntry[];
	platformProviders: readonly UserLlmProvider[];
	platformModels: readonly UserModelEntry[];
	platformIdentityOverrides?: Record<string, ProviderIdentitySettings>;
	platformProxyOverrides?: Record<string, ProviderProxyOverride>;
	providerPolicies?: ProviderPoliciesSettings;
	defaultModel: string;
	applyImportResult: (result: ModelProviderImportResult) => void;
	saveProviderCopy: (draft: ModelProviderCopyDraft) => void;
	showTransientToast?: (ok: boolean, text: string, durationMs?: number) => void;
	t: TFunction;
}

/** 总 hook 返回：三类动作的状态并集 */
export type UseModelProviderTransferResult = UseProviderExportResult & UseProviderImportResult & UseProviderCopyResult;

/**
 * 组合模型提供商的导出、导入与复制状态。
 */
export function useModelProviderTransfer(options: UseModelProviderTransferOptions): UseModelProviderTransferResult {
	const {
		localProviders,
		localModels,
		platformProviders,
		platformModels,
		platformIdentityOverrides,
		platformProxyOverrides,
		providerPolicies,
		defaultModel,
		applyImportResult,
		saveProviderCopy,
		showTransientToast,
		t,
	} = options;

	/** 导出状态与动作 */
	const exportState = useProviderExport({
		localProviders,
		localModels,
		platformProviders,
		platformModels,
		platformIdentityOverrides,
		platformProxyOverrides,
		providerPolicies,
		showTransientToast,
		t,
	});
	/** 导入状态与动作 */
	const importState = useProviderImport({
		localProviders,
		localModels,
		defaultModel,
		providerPolicies,
		applyImportResult,
		showTransientToast,
		t,
	});
	/** 复制状态与动作 */
	const copyState = useProviderCopy({
		localModels,
		platformModels,
		platformIdentityOverrides,
		platformProxyOverrides,
		providerPolicies,
		saveProviderCopy,
		showTransientToast,
		t,
	});

	return { ...exportState, ...importState, ...copyState };
}
